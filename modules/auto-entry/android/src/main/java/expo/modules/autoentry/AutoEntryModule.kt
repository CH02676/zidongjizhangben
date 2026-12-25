package expo.modules.autoentry

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AutoEntryModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AutoEntry")

    Function("getStatus") {
      mapOf("supported" to true, "enabled" to false)
    }
  }
}
