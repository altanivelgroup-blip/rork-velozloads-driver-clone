package expo.modules.velozsignature

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class VelozSignatureModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VelozSignature")
    View(VelozSignatureView::class) {
      Events("onStrokeStarted", "onStrokeFinished", "onStrokeCancelled")
      Prop("tone") { view: VelozSignatureView, tone: String -> view.setTone(tone) }
    }
  }
}
