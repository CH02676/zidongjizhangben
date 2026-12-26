package expo.modules.autoentry

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class AutoEntryNotificationListener : NotificationListenerService() {
  override fun onListenerConnected() {
    super.onListenerConnected()
    connected = true
  }

  override fun onListenerDisconnected() {
    super.onListenerDisconnected()
    connected = false
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    try {
      val notification = sbn.notification ?: return
      if (!AutoEntryPackages.isAllowed(sbn.packageName)) return
      if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
      if (sbn.isOngoing) return
      val extras = notification.extras ?: return
      val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
      val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
      val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
      val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.joinToString(" ") { it.toString() }
      val body = listOf(bigText, text, lines).firstOrNull { !it.isNullOrBlank() }.orEmpty()
      if (title.isBlank() && body.isBlank()) return
      AutoEntryEventBus.emit(
        mapOf(
          "channel" to "notification",
          "packageName" to sbn.packageName,
          "title" to title,
          "text" to body,
          "postedAt" to sbn.postTime.toDouble(),
          "key" to sbn.key
        )
      )
    } catch (_: Throwable) {
      // 单个通知解析异常不影响监听服务
    }
  }

  companion object {
    @Volatile
    var connected: Boolean = false
      private set

    /**
     * 请求系统重新绑定通知监听。部分机型（如 MIUI）在后台被清理或覆盖安装后不会自动重绑，
     * 应用在前台时主动调用 requestRebind 可恢复监听。
     */
    fun requestRebind(context: Context?): Boolean {
      if (context == null) return false
      return try {
        NotificationListenerService.requestRebind(ComponentName(context, AutoEntryNotificationListener::class.java))
        true
      } catch (_: Throwable) {
        false
      }
    }

    /** 读取系统「通知使用权」白名单，判断本应用的监听服务是否已开启。 */
    fun isListenerEnabled(context: Context?): Boolean {
      if (context == null) return false
      val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: return false
      val component = ComponentName(context, AutoEntryNotificationListener::class.java)
      return enabled.split(":").any { ComponentName.unflattenFromString(it) == component }
    }
  }
}
