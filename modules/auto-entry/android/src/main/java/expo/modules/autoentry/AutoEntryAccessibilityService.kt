package expo.modules.autoentry

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * 仅读取微信/支付宝当前窗口文本，识别到支付/退款结果页时把合并文本交给 JS 解析；不写日志、不落盘。
 * 注意：实测部分微信版本不向无障碍服务暴露界面节点（根节点无子节点），这种情况下不会产生事件。
 */
class AutoEntryAccessibilityService : AccessibilityService() {
  private var lastSignature: String = ""
  private var lastEmitAt: Long = 0L

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (event == null) return
    try {
      val pkg = event.packageName?.toString() ?: return
      if (pkg != AutoEntryPackages.WECHAT && pkg != AutoEntryPackages.ALIPAY) return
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
      val text = texts.joinToString(" ").replace(Regex("\\s+"), " ").trim()
      if (text.isEmpty() || text.length > 600) return
      if (!PAYMENT_HINT_RE.containsMatchIn(text)) return
      if (!AMOUNT_HINT_RE.containsMatchIn(text)) return
      val now = System.currentTimeMillis()
      val signature = "$pkg|$text"
      if (signature == lastSignature && now - lastEmitAt < SAME_TEXT_THROTTLE_MS) return
      lastSignature = signature
      lastEmitAt = now
      AutoEntryEventBus.emit(
        mapOf(
          "channel" to "accessibility",
          "packageName" to pkg,
          "title" to "",
          "text" to text,
          "postedAt" to now.toDouble(),
          "key" to event.windowId.toString()
        )
      )
    } catch (_: Throwable) {
      // 单个界面事件解析异常不影响无障碍服务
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
    super.onDestroy()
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

  companion object {
    @Volatile
    var connected: Boolean = false
      private set

    private const val SAME_TEXT_THROTTLE_MS = 15_000L
    private val PAYMENT_HINT_RE = Regex("支付成功|付款成功|已支付|支付凭证|收款到账|收款码到账|转账成功|还款成功|退款成功|已退款|已退回")
    private val AMOUNT_HINT_RE = Regex("[¥￥]\\s*[0-9]|[0-9][0-9,]*\\.[0-9]{1,2}\\s*元")

    /** 读取系统无障碍白名单，判断本应用的无障碍服务是否已开启。 */
    fun isServiceEnabled(context: Context?): Boolean {
      if (context == null) return false
      val enabled = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
      val component = ComponentName(context, AutoEntryAccessibilityService::class.java)
      return enabled.split(":").any { ComponentName.unflattenFromString(it) == component }
    }
  }
}
