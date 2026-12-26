package expo.modules.autoentry

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** 开机后重新拉起前台常驻服务。 */
class AutoEntryBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context?, intent: Intent?) {
    if (context == null || intent == null) return
    if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
      AutoEntryKeepAliveService.start(context)
    }
  }
}
