package com.accountbook.typography

import android.app.Application
import android.content.Context
import android.content.res.Resources
import android.graphics.Typeface
import android.graphics.fonts.Font
import android.graphics.fonts.FontFamily
import android.os.Build
import com.facebook.react.common.assets.ReactFontManager
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package

/** Register before the React surface mounts; no asynchronous font swap or network permission. */
class BrandTypographyPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) {
        val manager = ReactFontManager.getInstance()
        manager.addCustomFont(application, "Noto Sans KR", R.font.accountbook_noto_kr)
        if (Build.VERSION.SDK_INT >= 29) {
          AuthFallback.register(application.resources, manager)
        } else {
          // Android before 10 has no public custom fallback chain.
          manager.addCustomFont(application, "Inter", R.font.accountbook_inter)
          manager.addCustomFont(application, "Noto Sans", R.font.accountbook_noto_sans)
        }
      }
    })
}

/** The Latin source fonts do not cover Hangul. Keep shaping inside a single editable native field. */
@android.annotation.TargetApi(29)
private object AuthFallback {
  private fun family(resources: Resources, fontId: Int): FontFamily {
    val regular = Font.Builder(resources, fontId)
      .setFontVariationSettings("'wght' 400").setWeight(400).build()
    val family = FontFamily.Builder(regular)
    // Each weight references the same read-only mapped font bytes.
    for (weight in intArrayOf(300, 500)) {
      family.addFont(Font.Builder(regular.buffer)
        .setFontVariationSettings("'wght' " + weight).setWeight(weight).build())
    }
    return family.build()
  }

  fun register(resources: Resources, manager: ReactFontManager) {
    val korean = family(resources, R.font.noto_sans_kr_variable)
    for ((name, id) in listOf("Inter" to R.font.inter_variable, "Noto Sans" to R.font.noto_sans_variable)) {
      val mixed = Typeface.CustomFallbackBuilder(family(resources, id))
        .addCustomFallback(korean).setSystemFallback("sans-serif").build()
      manager.addCustomFont(name, mixed)
    }
  }
}
