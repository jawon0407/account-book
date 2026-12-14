package com.accountbook.probe

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.defaults.DefaultReactHost
import com.facebook.react.uimanager.ViewManager

class ProbeApp : Application(), ReactApplication {
  override val reactHost: ReactHost by lazy {
    DefaultReactHost.getDefaultReactHost(this, PackageList(this).packages.apply { add(ProbePackage()) }, useDevSupport = false)
  }
  override fun onCreate() { super.onCreate(); loadReactNative(this) }
}

private class ProbePackage : ReactPackage {
  override fun createViewManagers(context: ReactApplicationContext) = emptyList<ViewManager<*, *>>()
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(ProofBridge(context))
}

private class ProofBridge(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ReminderProbeProof"
  @ReactMethod fun finish(nonce: String, value: String) {
    UiThreadUtil.runOnUiThread { AuthorityJob.complete?.invoke(nonce, value) }
  }
}
