package com.accountbook.probe

import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

/** The isolated probe host loads its own offline bundle, not Expo's development launcher. */
class BillActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(com.accountbook.dev.R.style.AppTheme)
    super.onCreate(null)
  }
  override fun getMainComponentName() = "main"
  override fun createReactActivityDelegate() = DefaultReactActivityDelegate(this, "main", fabricEnabled)
}
