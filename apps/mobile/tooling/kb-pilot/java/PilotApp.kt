package com.accountbook.kbpilot

import android.app.Application
import android.os.Bundle
import com.facebook.react.PackageList
import com.facebook.react.ReactActivity
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.facebook.react.defaults.DefaultReactHost

class PilotApp : Application(), ReactApplication {
  override val reactHost: ReactHost by lazy {
    DefaultReactHost.getDefaultReactHost(this, PackageList(this).packages, useDevSupport = false)
  }
  override fun onCreate() { super.onCreate(); loadReactNative(this) }
}
class PilotActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) { setTheme(com.accountbook.dev.R.style.AppTheme); super.onCreate(null) }
  override fun getMainComponentName() = "main"
  override fun createReactActivityDelegate() = DefaultReactActivityDelegate(this, "main", fabricEnabled)
}
