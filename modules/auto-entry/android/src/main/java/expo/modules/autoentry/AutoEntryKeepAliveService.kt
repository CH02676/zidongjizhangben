package expo.modules.autoentry

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder

/** 前台常驻服务：只用于保持自动记账监听进程存活；通知不含任何交易信息。 */
class AutoEntryKeepAliveService : Service() {
  override fun onCreate() {
    super.onCreate()
    running = true
    createChannel()
    startForeground(NOTIFICATION_ID, buildNotification())
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

  override fun onTaskRemoved(rootIntent: Intent?) {
    super.onTaskRemoved(rootIntent)
    // 从最近任务划掉时尝试重新拉起前台服务；部分系统（如 MIUI 未锁定后台）会直接强停，需用户锁定后台。
    start(this)
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  private fun createChannel() {
    val manager = getSystemService(NotificationManager::class.java) ?: return
    if (manager.getNotificationChannel(CHANNEL_ID) == null) {
      val channel = NotificationChannel(CHANNEL_ID, "自动记账运行状态", NotificationManager.IMPORTANCE_LOW)
      channel.setShowBadge(false)
      manager.createNotificationChannel(channel)
    }
  }

  private fun buildNotification(): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val contentIntent = if (launchIntent != null) {
      PendingIntent.getActivity(
        this,
        0,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    } else {
      null
    }
    val builder = Notification.Builder(this, CHANNEL_ID)
      .setContentTitle("记账本自动记账运行中")
      .setContentText("正在监听付款通知与支付页面")
      .setSmallIcon(android.R.drawable.stat_notify_sync)
      .setOngoing(true)
    if (contentIntent != null) builder.setContentIntent(contentIntent)
    return builder.build()
  }

  companion object {
    private const val CHANNEL_ID = "auto_entry_keepalive"
    private const val NOTIFICATION_ID = 9101

    @Volatile
    var running: Boolean = false
      private set

    fun start(context: Context?) {
      if (context == null) return
      try {
        val intent = Intent(context, AutoEntryKeepAliveService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      } catch (_: Throwable) {
        // 保活启动失败不影响自动记账其它功能
      }
    }
  }
}
