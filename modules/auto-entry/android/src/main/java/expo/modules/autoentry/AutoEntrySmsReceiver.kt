package expo.modules.autoentry

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

/** 只把银行号段/银行签名短信转发给 JS（不写日志、不落盘）；其余短信直接丢弃。 */
class AutoEntrySmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context?, intent: Intent?) {
    if (context == null || intent == null) return
    try {
      val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
      if (messages.isEmpty()) return
      val sender = messages.first().originatingAddress?.trim().orEmpty()
      val body = messages.joinToString("") { it.messageBody.orEmpty() }.trim()
      if (sender.isEmpty() || body.isEmpty()) return
      if (!isBankSms(sender, body)) return
      AutoEntryEventBus.emit(
        mapOf(
          "channel" to "sms",
          "packageName" to "sms",
          "title" to "",
          "text" to body,
          "sender" to sender,
          "postedAt" to System.currentTimeMillis().toDouble(),
          "key" to null
        )
      )
    } catch (_: Throwable) {
      // 解析短信失败时静默忽略
    }
  }

  companion object {
    private val BANK_SHORT_CODE_RE = Regex("^95\\d{3}$")
    private val BANK_SIGNATURE_RE = Regex("[【\\[]([^】\\]]*银行[^】\\]]*)[】\\]]")

    fun isBankSms(sender: String, body: String): Boolean {
      if (BANK_SHORT_CODE_RE.matches(sender)) return true
      return BANK_SIGNATURE_RE.containsMatchIn(body)
    }
  }
}
