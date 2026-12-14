package com.accountbook.notificationaccess

import android.app.Activity
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import expo.modules.kotlin.activityresult.AppContextActivityResultContract

/** A transient read grant for one user-selected image. No storage permission or persisted provider grant. */
internal class ProfilePhotoContract : AppContextActivityResultContract<String, String?> {
  override fun createIntent(context: Context, input: String): Intent =
    Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      type = "image/*"
      addCategory(Intent.CATEGORY_OPENABLE)
      putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false)
      putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/jpeg", "image/png", "image/webp"))
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

  override fun parseResult(input: String, resultCode: Int, intent: Intent?): String? {
    if (resultCode != Activity.RESULT_OK) return null
    return intent?.data?.takeIf { it.scheme == ContentResolver.SCHEME_CONTENT && !it.authority.isNullOrBlank() }?.toString()
  }
}
