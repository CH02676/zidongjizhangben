package com.google.android.accessibility.selecttospeak

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityService.ScreenshotResult
import android.accessibilityservice.AccessibilityService.TakeScreenshotCallback
import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import expo.modules.autoentry.AutoEntryEventBus
import expo.modules.autoentry.AutoEntryPackages

/**
 * 无障碍读取微信/支付宝界面文本：
 * - 支付宝与可暴露节点的微信页面：沿用读取节点文本的方式；
 * - 微信不暴露节点（如 8.0.80）：在非聊天/主界面时用本机截屏 + ML Kit 中文 OCR 兜底读取，截屏只在内存处理并立即回收；
 * - 不写日志、不保存界面原文与截图，只把识别到的文本交给 JS 解析后落库金额/商户/单号。
 */
class SelectToSpeakService : AccessibilityService() {
  private val handler = Handler(Looper.getMainLooper())
  private val pendingOcr = Runnable { inspectWechatWithOcr() }

  private var lastSignature: String = ""
  private var lastEmitAt: Long = 0L
  private var lastWindowId: Int = 0
  private var pageToken: Long = 0L

  private var lastWechatWindowClass: String? = null
  private var lastWindowStateEventAt: Long = 0L
  private var eventGeneration: Long = 0L
  private var followUpGeneration: Long = Long.MIN_VALUE

  private var recognizer: TextRecognizer? = null
  private var ocrInFlight = false
  private var lastOcrRequestAt: Long = 0L
  private var ocrAttempts = 0

  // 红包发送流程：发红包页记下金额 → 支付确认页标记已进入支付 → 回到聊天页/成功页补发一条「红包已发出」事件。
  // 只在内存保存金额，不保存界面原文。
  private var redPacketAmount: String? = null
  private var redPacketPreparedAt: Long = 0L
  private var redPacketAuthAt: Long = 0L
  private var lastTraceLine: String = ""
  private var traceCount: Int = 0

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (event == null) return
    try {
      val pkg = event.packageName?.toString() ?: return
      if (pkg != AutoEntryPackages.WECHAT && pkg != AutoEntryPackages.ALIPAY) return
      if (pkg == AutoEntryPackages.ALIPAY) {
        val text = collectVisibleText(pkg)
        if (text.isNotEmpty()) emitNodeText(pkg, text, event.windowId)
        return
      }
      handleWechatEvent(event, pkg)
    } catch (_: Throwable) {
      // 单个界面事件解析异常不影响无障碍服务
    }
  }

  /** 支付宝以及能读到节点的微信页面：沿用原有的节点文本读取与过滤。 */
  private fun emitNodeText(pkg: String, text: String, windowId: Int) {
    if (text.length > 600) return
    if (!PAYMENT_HINT_RE.containsMatchIn(text)) return
    if (!AMOUNT_HINT_RE.containsMatchIn(text)) return
    emitEvent(pkg, text, windowId)
  }

  private fun emitEvent(pkg: String, text: String, windowId: Int) {
    val now = System.currentTimeMillis()
    val signature = "$pkg|$pageToken|$windowId|$text"
    if (signature == lastSignature && now - lastEmitAt < SAME_TEXT_THROTTLE_MS) return
    lastSignature = signature
    lastEmitAt = now
    lastWindowId = windowId
    AutoEntryEventBus.emit(
      mapOf(
        "channel" to "accessibility",
        "packageName" to pkg,
        "title" to "",
        "text" to text,
        "postedAt" to now.toDouble(),
        "key" to "$windowId-$pageToken"
      )
    )
  }

  private fun handleWechatEvent(event: AccessibilityEvent, pkg: String) {
    trackWechatWindowClass(event)
    eventGeneration += 1
    ocrAttempts = 0
    lastWindowId = event.windowId
    val now = SystemClock.uptimeMillis()
    // 支付确认后回到微信聊天页：没有独立支付成功页时，用之前记下的红包金额补发「红包已发出」事件。
    // 若从发红包页直接返回聊天页（没进入支付确认页），说明用户取消了发红包，清空暂存金额避免误记。
    if (isWechatChatWindow()) {
      if (redPacketAuthAt > 0L && now - redPacketAuthAt <= RED_PACKET_AUTH_TIMEOUT_MS) {
        trace("node chat-complete class=${shortClass()} evt=${event.eventType}")
        completeRedPacketSend()
        return
      }
      if (redPacketAuthAt == 0L && redPacketPreparedAt > 0L) {
        trace("node chat-cancel class=${shortClass()} evt=${event.eventType}")
        clearRedPacketState()
      }
    }
    // 微信只读当前活动窗口：不要把后台聊天页/旧转账卡片与红包详情页文本拼在一起，否则会把红包页误判成转账退款。
    val text = collectActiveWindowText(pkg)
    if (text.isNotEmpty()) {
      if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || isRedPacketTraceInterested(text)) {
        trace("node class=${shortClass()} evt=${event.eventType} len=${text.length} flags=${flagsOf(text)} prep=${redPacketAmount != null} auth=${redPacketAuthAt > 0L} skip=${shouldSkipWechatOcr()}")
      }
      if (trackRedPacketSend(text)) return
      emitWechatNodeText(pkg, text, event.windowId)
      return
    }
    if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || redPacketPreparedAt > 0L || redPacketAuthAt > 0L) {
      trace("node-empty class=${shortClass()} evt=${event.eventType} skip=${shouldSkipWechatOcr()} prep=${redPacketAmount != null} auth=${redPacketAuthAt > 0L}")
    }
    // 微信页面节点为空：等页面稳定后尝试截屏 OCR（仅微信、且不在聊天/主界面等页面）
    handler.removeCallbacks(pendingOcr)
    handler.postDelayed(pendingOcr, PAGE_SETTLE_DELAY_MS)
  }

  private fun isWechatChatWindow(): Boolean =
    lastWechatWindowClass?.contains("LauncherUI", ignoreCase = true) == true

  /**
   * 跟踪发红包流程并返回是否已经补发了「红包已发出」事件。
   * 发红包页/支付确认页本身仍会被后续过滤拦截，不会提前记账；只有确认支付后返回聊天页或出现支付成功页才补发一次。
   */
  private fun trackRedPacketSend(text: String): Boolean {
    val now = SystemClock.uptimeMillis()
    if (redPacketAuthAt > 0L && now - redPacketAuthAt > RED_PACKET_AUTH_TIMEOUT_MS) clearRedPacketState()
    if (redPacketPreparedAt > 0L && redPacketAuthAt == 0L && now - redPacketPreparedAt > RED_PACKET_PREPARE_TIMEOUT_MS) clearRedPacketState()

    if (redPacketAuthAt > 0L && PAYMENT_FAILURE_RE.containsMatchIn(text)) {
      trace("pay-failure class=${shortClass()}")
      clearRedPacketState()
      return false
    }

    val preparePage = RED_PACKET_PREPARE_RE.containsMatchIn(text) || isPrepareWindowClass()
    val hasAmountCue = YUAN_AMOUNT_RE.containsMatchIn(text) || BARE_DECIMAL_RE.containsMatchIn(text)
    // 支付确认页不一定出现「确认支付/支付密码」字样（不同微信版本文案不同）：
    // 发红包页之后进入的任意非聊天、带金额的微信支付页面都视为已进入支付确认。
    val auth = PAYMENT_AUTH_RE.containsMatchIn(text) || (
      !preparePage && !isWechatChatWindow() && hasAmountCue && redPacketPreparedAt > 0L
      && now - redPacketPreparedAt <= RED_PACKET_PREPARE_TIMEOUT_MS
    )
    if (auth && redPacketPreparedAt > 0L && now - redPacketPreparedAt <= RED_PACKET_PREPARE_TIMEOUT_MS) {
      if (redPacketAmount == null) redPacketAmount = extractYuanAmount(text)
      if (redPacketAmount != null) {
        redPacketAuthAt = now
        if (PAYMENT_SUCCESS_RE.containsMatchIn(text)) completeRedPacketSend()
        // 支付确认/密码页本身不记账，交给后续成功页或返回聊天页补发事件。
        return true
      }
      return false
    }
    if (preparePage) {
      val amount = extractYuanAmount(text)
      if (amount != null) {
        redPacketAmount = amount
        redPacketPreparedAt = now
        if (!auth) redPacketAuthAt = 0L
        // 发红包输入页不提前记账，只记下金额等待支付确认。
        return true
      }
      if (!auth) redPacketAuthAt = 0L
      return false
    }
    if (redPacketAuthAt > 0L && now - redPacketAuthAt <= RED_PACKET_AUTH_TIMEOUT_MS) {
      // 支付确认后出现成功页/红包页，或进入聊天页，按已支付补发一次红包支出。
      // 取消支付会回到带「塞钱进红包」的发红包页或在聊天页清理状态，不会误记。
      if (PAYMENT_SUCCESS_RE.containsMatchIn(text) || isWechatChatWindow() || text.contains("红包")) {
        completeRedPacketSend()
        return true
      }
    }
    return false
  }

  private fun completeRedPacketSend() {
    val amount = redPacketAmount
    clearRedPacketState()
    if (amount == null) return
    val now = System.currentTimeMillis()
    trace("emit red-packet-sent class=${shortClass()}")
    AutoEntryEventBus.emit(
      mapOf(
        "channel" to "accessibility",
        "packageName" to AutoEntryPackages.WECHAT,
        "title" to "",
        "text" to "红包已发出$amount",
        "postedAt" to now.toDouble(),
        "key" to "rp-$now-${lastWindowId}-$pageToken"
      )
    )
  }

  private fun clearRedPacketState() {
    redPacketAmount = null
    redPacketPreparedAt = 0L
    redPacketAuthAt = 0L
  }

  private fun extractYuanAmount(text: String): String? {
    val match = YUAN_AMOUNT_RE.find(text)
    if (match != null) {
      val raw = (if (match.groupValues[1].isNotEmpty()) match.groupValues[1] else match.groupValues[2])
        .replace(",", "").trim()
      if (raw.isNotEmpty() && (raw.toDoubleOrNull() ?: 0.0) > 0.0) return "¥$raw"
    }
    // 发红包输入页金额输入框可能只暴露「0.01」而没有 ¥/元，取页面中唯一的合理小数金额。
    val bare = BARE_DECIMAL_RE.findAll(text).map { it.groupValues[1] }
      .filter { value -> value.toDoubleOrNull()?.let { it > 0.0 && it <= 200.0 } == true }
      .distinct().toList()
    if (bare.size == 1) return "¥${bare[0]}"
    return null
  }

  private fun isPrepareWindowClass(): Boolean {
    val cls = lastWechatWindowClass ?: return false
    return cls.contains("LuckyMoneyNewPrepareUI", ignoreCase = true) || cls.contains("LuckyMoneyPrepareUI", ignoreCase = true)
  }

  private fun shortClass(): String {
    val cls = lastWechatWindowClass ?: return "-"
    return cls.substringAfterLast('.')
  }

  private fun isRedPacketTraceInterested(text: String): Boolean {
    return text.contains("红包") || text.contains("支付") || text.contains("塞钱") ||
      PAYMENT_AUTH_RE.containsMatchIn(text) || PAYMENT_SUCCESS_RE.containsMatchIn(text) || PAYMENT_FAILURE_RE.containsMatchIn(text)
  }

  private fun flagsOf(text: String): String {
    val sb = StringBuilder()
    if (text.contains("塞钱进红包")) sb.append('A')
    if (text.contains("红包封面")) sb.append('B')
    if (YUAN_AMOUNT_RE.containsMatchIn(text)) sb.append('C')
    if (BARE_DECIMAL_RE.containsMatchIn(text)) sb.append('D')
    if (PAYMENT_AUTH_RE.containsMatchIn(text)) sb.append('E')
    if (PAYMENT_SUCCESS_RE.containsMatchIn(text)) sb.append('F')
    if (text.contains("红包")) sb.append('G')
    if (text.contains("退款") || text.contains("退回") || text.contains("退还")) sb.append('H')
    if (text.contains("等待对方领取") || text.contains("已被领完") || text.contains("领取了你的红包") || text.contains("恭喜发财")) sb.append('I')
    if (text.contains("拼手气") || text.contains("普通红包")) sb.append('J')
    if (text.contains("确认收款") || text.contains("开红包")) sb.append('K')
    if (text.contains("支付密码")) sb.append('L')
    if (text.contains("指纹") || text.contains("面容")) sb.append('M')
    return if (sb.isEmpty()) "-" else sb.toString()
  }

  /** 仅记录页面结构特征的本地诊断（不包含任何界面/通知原文），用于排查发红包流程页面文案差异。 */
  private fun trace(line: String) {
    try {
      traceCount += 1
      val compact = "${System.currentTimeMillis() / 1000 % 100000} $line"
      if (compact == lastTraceLine) return
      if (traceCount % 30 != 0 && compact == lastTraceLine) return
      lastTraceLine = compact
      val file = java.io.File(applicationContext.filesDir, "auto-entry-trace.log")
      if (file.length() > 120_000L) {
        val backup = java.io.File(applicationContext.filesDir, "auto-entry-trace.old.log")
        backup.delete()
        file.renameTo(backup)
      }
      java.io.FileOutputStream(file, true).use { out ->
        out.write((compact + "\n").toByteArray(Charsets.UTF_8))
      }
    } catch (_: Throwable) {
    }
  }

  /**
   * 微信节点文本只在支付/账单等结果页使用：当前窗口是主界面/聊天页（LauncherUI 等）或类名未知时忽略，
   * 避免聊天列表整页文本里的旧消息预览（如「已支付¥7.14」）被误当成新付款。
   */
  private fun emitWechatNodeText(pkg: String, text: String, windowId: Int) {
    if (shouldSkipWechatOcr()) return
    if (text.length > WECHAT_NODE_MAX_LENGTH) return
    if (WECHAT_NODE_BLOCKED_RE.containsMatchIn(text)) return
    emitNodeText(pkg, text, windowId)
  }

  private fun trackWechatWindowClass(event: AccessibilityEvent) {
    if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    val className = event.className?.toString()?.takeIf { it.isNotBlank() } ?: return
    // 始终以最新的窗口类名为准：微信主界面与聊天页都是 LauncherUI，回到聊天页后必须跳过 OCR，
    // 不能再因“最近出现过非 Launcher 窗口”而忽略 LauncherUI 事件（会把聊天页截图误识别成支付页）。
    lastWechatWindowClass = className
    lastWindowStateEventAt = SystemClock.uptimeMillis()
    pageToken += 1L
  }

  private fun shouldSkipWechatOcr(): Boolean {
    // 还不知道当前页面类名时宁可不截屏，避免在微信首页/聊天页误触发。
    val windowClass = lastWechatWindowClass ?: return true
    return SKIP_OCR_CLASS_MARKERS.any { windowClass.contains(it, ignoreCase = true) }
  }

  private fun collectActiveWindowText(pkg: String): String {
    val texts = ArrayList<String>()
    val activeRoot = rootInActiveWindow
    if (activeRoot != null && activeRoot.packageName?.toString() == pkg) {
      collectTexts(activeRoot, texts, 0)
    }
    return texts.joinToString(" ").replace(Regex("\\s+"), " ").trim()
  }

  private fun collectVisibleText(pkg: String): String {
    val texts = ArrayList<String>()
    val activeRoot = rootInActiveWindow
    if (activeRoot != null && activeRoot.packageName?.toString() == pkg) {
      collectTexts(activeRoot, texts, 0)
    }
    try {
      val wins = windows
      if (wins != null) {
        for (w in wins) {
          val r = w.root ?: continue
          if (r.packageName?.toString() != pkg) continue
          if (activeRoot != null && r === activeRoot) continue
          collectTexts(r, texts, 0)
        }
      }
    } catch (_: Throwable) {
    }
    return texts.joinToString(" ").replace(Regex("\\s+"), " ").trim()
  }

  private fun inspectWechatWithOcr() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    if (ocrInFlight || shouldSkipWechatOcr()) return
    val rootPkg = rootInActiveWindow?.packageName?.toString()
    if (rootPkg != AutoEntryPackages.WECHAT) return

    val now = SystemClock.uptimeMillis()
    val wait = lastOcrRequestAt + OCR_MIN_INTERVAL_MS - now
    if (wait > 0) {
      if (ocrAttempts < MAX_OCR_RETRIES) {
        ocrAttempts += 1
        scheduleOcr(wait)
      }
      return
    }

    lastOcrRequestAt = now
    ocrInFlight = true
    val generation = eventGeneration
    try {
      takeScreenshot(Display.DEFAULT_DISPLAY, mainExecutor, object : TakeScreenshotCallback {
        override fun onSuccess(screenshotResult: ScreenshotResult) {
          handleScreenshot(screenshotResult, generation)
        }

        override fun onFailure(errorCode: Int) {
          finishOcrAttempt()
        }
      })
    } catch (_: Throwable) {
      finishOcrAttempt()
    }
  }

  private fun scheduleOcr(delayMs: Long) {
    handler.removeCallbacks(pendingOcr)
    handler.postDelayed(pendingOcr, delayMs)
  }

  private fun finishOcrAttempt() {
    ocrInFlight = false
    if (ocrAttempts >= MAX_OCR_RETRIES) return
    ocrAttempts += 1
    scheduleOcr(OCR_RETRY_DELAY_MS)
  }

  private fun handleScreenshot(result: ScreenshotResult, generation: Long) {
    val buffer = result.hardwareBuffer
    if (buffer == null) {
      finishOcrAttempt()
      return
    }
    val hardware = try {
      Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)
    } catch (_: Throwable) {
      null
    } finally {
      buffer.close()
    }
    if (hardware == null) {
      finishOcrAttempt()
      return
    }
    val software = try {
      hardware.copy(Bitmap.Config.ARGB_8888, false)
    } catch (_: Throwable) {
      null
    } finally {
      hardware.recycle()
    }
    if (software == null) {
      finishOcrAttempt()
      return
    }
    val scaled = if (software.width > OCR_MAX_WIDTH) {
      val targetHeight = (software.height * OCR_MAX_WIDTH / software.width).coerceAtLeast(1)
      val resized = try {
        Bitmap.createScaledBitmap(software, OCR_MAX_WIDTH, targetHeight, true)
      } catch (_: Throwable) {
        null
      }
      software.recycle()
      if (resized == null) {
        finishOcrAttempt()
        return
      }
      resized
    } else {
      software
    }
    runOcr(scaled, generation)
  }

  private fun runOcr(bitmap: Bitmap, generation: Long) {
    val client = recognizer ?: TextRecognition.getClient(ChineseTextRecognizerOptions.Builder().build())
      .also { recognizer = it }
    try {
      client.process(InputImage.fromBitmap(bitmap, 0))
        .addOnSuccessListener { result ->
          if (!bitmap.isRecycled) bitmap.recycle()
          ocrInFlight = false
          val currentPkg = rootInActiveWindow?.packageName?.toString()
          if (currentPkg != AutoEntryPackages.WECHAT) return@addOnSuccessListener
          val lines = result.textBlocks
            .flatMap { it.lines }
            .map { it.text.trim() }
            .filter { it.isNotEmpty() }
          var matched = false
          if (lines.isNotEmpty()) matched = processWechatOcrText(lines)
          val loading = lines.isEmpty() || lines.any { it.contains("加载中") || it.contains("正在加载") }
          val now = SystemClock.uptimeMillis()
          val recentWindowChange = now - lastWindowStateEventAt < RECENT_WINDOW_CHANGE_MS
          if ((loading || eventGeneration != generation || (recentWindowChange && !matched)) &&
            followUpGeneration != generation &&
            ocrAttempts < MAX_OCR_RETRIES
          ) {
            followUpGeneration = generation
            ocrAttempts += 1
            scheduleOcr(OCR_FOLLOW_UP_DELAY_MS)
          }
        }
        .addOnFailureListener {
          if (!bitmap.isRecycled) bitmap.recycle()
          finishOcrAttempt()
        }
    } catch (_: Throwable) {
      if (!bitmap.isRecycled) bitmap.recycle()
      finishOcrAttempt()
    }
  }

  private fun processWechatOcrText(lines: List<String>): Boolean {
    val text = lines.joinToString("\n").take(MAX_OCR_TEXT_LENGTH)
    if (isRedPacketTraceInterested(text) || redPacketPreparedAt > 0L || redPacketAuthAt > 0L) {
      trace("ocr class=${shortClass()} len=${text.length} flags=${flagsOf(text)} prep=${redPacketAmount != null} auth=${redPacketAuthAt > 0L}")
    }
    if (trackRedPacketSend(text)) return true
    val compact = text.filterNot { it.isWhitespace() }
    if (OCR_BLOCKED_RE.containsMatchIn(compact)) return false
    val successHint = OCR_PAYMENT_HINT_RE.containsMatchIn(compact)
    val resultPageCue = compact.contains("摇一摇") && compact.contains("完成") &&
      !compact.contains("收款") && !compact.contains("到账") && !compact.contains("退款")
    if (!successHint && !resultPageCue) return false
    if (!hasOcrAmountHint(text)) return false
    // 账单/交易/退款详情页应带支付或退款时间；页面尚未加载完整时先不交给 JS，等待补拍。
    if (OCR_BILL_MARKER_RE.containsMatchIn(compact) && !OCR_TIME_RE.containsMatchIn(compact)) {
      return false
    }
    val now = System.currentTimeMillis()
    val signature = "ocr|$pageToken|$lastWindowId|$text"
    if (signature == lastSignature && now - lastEmitAt < SAME_TEXT_THROTTLE_MS) return false
    lastSignature = signature
    lastEmitAt = now
    AutoEntryEventBus.emit(
      mapOf(
        "channel" to "accessibility",
        "packageName" to AutoEntryPackages.WECHAT,
        "title" to "",
        "text" to text,
        "postedAt" to now.toDouble(),
        "key" to "ocr-$lastWindowId-$pageToken"
      )
    )
    return true
  }

  private fun hasOcrAmountHint(text: String): Boolean {
    if (AMOUNT_HINT_RE.containsMatchIn(text)) return true
    return OCR_BARE_AMOUNT_RE.containsMatchIn(text)
  }

  private fun collectTexts(node: AccessibilityNodeInfo?, out: MutableList<String>, depth: Int) {
    if (node == null || depth > 24 || out.size >= 80) return
    val text = node.text?.toString()?.trim()
    if (!text.isNullOrEmpty()) out.add(text)
    val desc = node.contentDescription?.toString()?.trim()
    if (!desc.isNullOrEmpty() && desc != text) out.add(desc)
    val count = node.childCount
    for (i in 0 until count) {
      collectTexts(node.getChild(i), out, depth + 1)
    }
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    connected = true
  }

  override fun onInterrupt() {}

  override fun onUnbind(intent: android.content.Intent?): Boolean {
    connected = false
    return super.onUnbind(intent)
  }

  override fun onDestroy() {
    connected = false
    clearRedPacketState()
    handler.removeCallbacks(pendingOcr)
    recognizer?.close()
    recognizer = null
    super.onDestroy()
  }

  companion object {
    @Volatile
    var connected: Boolean = false
      private set

    private const val SAME_TEXT_THROTTLE_MS = 15_000L
    private const val PAGE_SETTLE_DELAY_MS = 400L
    private const val OCR_MIN_INTERVAL_MS = 900L
    private const val OCR_RETRY_DELAY_MS = 600L
    private const val OCR_FOLLOW_UP_DELAY_MS = 700L
    private const val RECENT_WINDOW_CHANGE_MS = 3_000L
    private const val MAX_OCR_RETRIES = 4
    private const val OCR_MAX_WIDTH = 900
    private const val MAX_OCR_TEXT_LENGTH = 3000
    private const val WECHAT_NODE_MAX_LENGTH = 400
    private const val RED_PACKET_PREPARE_TIMEOUT_MS = 120_000L
    private const val RED_PACKET_AUTH_TIMEOUT_MS = 45_000L

    private val YUAN_AMOUNT_RE = Regex("""(?:[¥￥]\s*|(?:RMB|CNY)\s*)([0-9][0-9,]*(?:\.[0-9]{1,2})?)|([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*元""")
    private val BARE_DECIMAL_RE = Regex("(?<![0-9.])([0-9]{1,7}\\.[0-9]{1,2})(?![0-9.])")
    private val RED_PACKET_PREPARE_RE = Regex("塞钱进红包|红包封面")
    private val PAYMENT_AUTH_RE = Regex("请输入支付密码|输入支付密码|确认支付|确认付款|立即支付|指纹支付|面容支付|验证指纹|验证面容|支付验证")
    private val PAYMENT_SUCCESS_RE = Regex("支付成功|付款成功|已支付|已付款|红包已发出|已发出红包")
    private val PAYMENT_FAILURE_RE = Regex("支付失败|付款失败|交易失败|支付取消|取消支付|验证失败|密码错误|余额不足")

    private val PAYMENT_HINT_RE = Regex("支付成功|付款成功|已支付|支付凭证|收款到账|收款码到账|成功收款|已收款|已收钱|收款成功|已存入零钱|已领取|领取成功|领取了.{0,12}红包|红包到账|红包金额|红包已发出|已发出红包|发出红包|等待对方领取|待对方领取|红包待领取|已被领完|已转账|转账成功|待对方(?:确认)?收[款钱]|等待对方(?:确认)?收[款钱]|对方已(?:收款|收钱)|向你转账|给你转账|转账给你|收到.{0,8}(?:转账|付款|红包)|还款成功|退款成功|已退款|已退回|已退还|已被?退还|已被?退回|退款到账|原路退回")
    private val AMOUNT_HINT_RE = Regex("[¥￥]\\s*[0-9]|[0-9][0-9,]*\\.[0-9]{1,2}\\s*元")
    private val OCR_BARE_AMOUNT_RE = Regex("(?m)^\\s*[¥￥\\-−–－﹣—~≈]*\\s*[0-9][0-9,]*\\.[0-9]{2}\\s*$")
    private val OCR_PAYMENT_HINT_RE = Regex("支付成功|付款成功|交易成功|转账成功|已转账|待对方(?:确认)?收[款钱]|等待对方(?:确认)?收[款钱]|对方已(?:收款|收钱)|已支付|已付款|已扣款|支付凭证|收款到账|收款码到账|成功收款|已收款|已收钱|收款成功|已存入零钱|已领取|领取成功|领取了.{0,12}红包|红包到账|红包金额|红包已发出|已发出红包|发出红包|等待对方领取|待对方领取|红包待领取|已被领完|未被领取|未领取|红包已发送|发了个红包|向你转账|给你转账|转账给你|收到.{0,8}(?:转账|付款|红包)|还款成功|退款成功|已退款|已退回|已退还|已被?退还|已被?退回|退款到账|原路退回")
    private val OCR_BLOCKED_RE = Regex("请输入支付密码|输入密码|确认支付|确认付款|待你确认收款|等待你确认收款|请收款|待收款|塞钱进红包|支付失败|付款失败|转账失败|交易失败|交易关闭|待支付|等待付款|加载中|正在加载|待确认|全部确认|自动记账|权限引导|规则管理|按住.{0,8}(?:说话|转文字)|文件传输助手|\\[(?:图片|语音|视频|表情|动画表情|文件|链接|位置)\\]|【(?:图片|语音|视频|表情|动画表情|文件|链接|位置)】")
    private val WECHAT_NODE_BLOCKED_RE = Regex("\\[(?:图片|语音|视频|表情|动画表情|文件|链接|位置)\\]|【(?:图片|语音|视频|表情|动画表情|文件|链接|位置)】|按住.{0,8}(?:说话|转文字)|待确认|全部确认|自动记账|权限引导|规则管理|加载中|正在加载|文件传输助手")
    private val OCR_BILL_MARKER_RE = Regex("当前状态|支付时[间问]|交易时[间问]|付款时[间问]|退款时[间问]|到账时[间问]|转账时[间问]|交易单号|商户单号|退款单号|转账单号")
    private val OCR_TIME_RE = Regex("\\d{4}\\s*年\\s*\\d{1,2}\\s*月\\s*\\d{1,2}\\s*日|\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}")
    private val SKIP_OCR_CLASS_MARKERS = listOf(
      "LauncherUI",
      "TmplWebView",
      "brandservice",
      "BaseScanUI",
      "AlbumPreviewUI",
      "Gallery",
    )

    /** 读取系统无障碍白名单，判断本应用的无障碍服务是否已开启。 */
    fun isServiceEnabled(context: Context?): Boolean {
      if (context == null) return false
      val enabled = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
      val component = ComponentName(context, SelectToSpeakService::class.java)
      return enabled.split(":").any { ComponentName.unflattenFromString(it) == component }
    }
  }
}
