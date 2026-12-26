package expo.modules.autoentry

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import com.google.android.accessibility.selecttospeak.SelectToSpeakService
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

private fun isIgnoringBatteryOptimizations(context: Context?): Boolean {
  if (context == null) return false
  val manager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
  return manager.isIgnoringBatteryOptimizations(context.packageName)
}

private fun openBatteryOptimizationSettings(context: Context?): Boolean {
  if (context == null) return false
  val candidates = listOf(
    Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}")),
    Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
  )
  for (intent in candidates) {
    try {
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
      return true
    } catch (_: Throwable) {
    }
  }
  return false
}

private fun openAutoStartSettings(context: Context?): Boolean {
  if (context == null) return false
  val candidates = listOf(
    Intent().setComponent(ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")),
    Intent("miui.intent.action.OP_AUTO_START"),
    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
  )
  for (intent in candidates) {
    try {
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
      return true
    } catch (_: Throwable) {
    }
  }
  return false
}

class AutoEntryModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AutoEntry")

    Events("onAutoEntryEvent")

    OnStartObserving("onAutoEntryEvent") {
      val weakModule = WeakReference(this@AutoEntryModule)
      AutoEntryEventBus.attach { event ->
        weakModule.get()?.sendEvent("onAutoEntryEvent", event)
      }
    }

    OnStopObserving("onAutoEntryEvent") {
      AutoEntryEventBus.detach()
    }

    Function("getStatus") {
      mapOf(
        "supported" to true,
        "enabled" to AutoEntryNotificationListener.isListenerEnabled(this@AutoEntryModule.appContext.reactContext),
        "connected" to AutoEntryNotificationListener.connected
      )
    }

    Function("drainEvents") {
      AutoEntryEventBus.drain()
    }

    Function("requestNotificationRebind") {
      AutoEntryNotificationListener.requestRebind(this@AutoEntryModule.appContext.reactContext)
    }

    Function("isAccessibilityEnabled") {
      SelectToSpeakService.isServiceEnabled(this@AutoEntryModule.appContext.reactContext)
    }

    Function("openAccessibilitySettings") {
      val context = this@AutoEntryModule.appContext.reactContext
      if (context == null) {
        false
      } else {
        try {
          val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(intent)
          true
        } catch (_: Throwable) {
          false
        }
      }
    }

    Function("openWechat") {
      val context = this@AutoEntryModule.appContext.reactContext
      if (context == null) {
        false
      } else {
        try {
          val intent = context.packageManager.getLaunchIntentForPackage(AutoEntryPackages.WECHAT)
          if (intent == null) {
            false
          } else {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            true
          }
        } catch (_: Throwable) {
          false
        }
      }
    }

    Function("isAccessibilityConnected") {
      SelectToSpeakService.connected
    }

    Function("startKeepAlive") {
      val context = this@AutoEntryModule.appContext.reactContext
      AutoEntryKeepAliveService.start(context)
      context != null
    }

    Function("isKeepAliveRunning") {
      AutoEntryKeepAliveService.running
    }

    Function("isIgnoringBatteryOptimizations") {
      isIgnoringBatteryOptimizations(this@AutoEntryModule.appContext.reactContext)
    }

    Function("openBatteryOptimizationSettings") {
      openBatteryOptimizationSettings(this@AutoEntryModule.appContext.reactContext)
    }

    Function("openAutoStartSettings") {
      openAutoStartSettings(this@AutoEntryModule.appContext.reactContext)
    }

    Function("openNotificationListenerSettings") {
      val context = this@AutoEntryModule.appContext.reactContext
      if (context == null) {
        false
      } else {
        try {
          val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(intent)
          true
        } catch (_: Throwable) {
          false
        }
      }
    }
  }
}
