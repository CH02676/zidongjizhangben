package expo.modules.autoentry

import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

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
        "enabled" to AutoEntryNotificationListener.isListenerEnabled(this@AutoEntryModule.appContext.reactContext)
      )
    }

    Function("drainEvents") {
      AutoEntryEventBus.drain()
    }

    Function("isAccessibilityEnabled") {
      AutoEntryAccessibilityService.isServiceEnabled(this@AutoEntryModule.appContext.reactContext)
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
