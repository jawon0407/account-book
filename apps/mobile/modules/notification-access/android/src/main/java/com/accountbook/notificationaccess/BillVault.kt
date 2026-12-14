package com.accountbook.notificationaccess

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Caller serializes operations. One private, non-backed-up AES-GCM envelope; no plaintext fallback. */
internal class BillVault(context: Context) {
  private val file=AtomicFile(File(context.noBackupFilesDir,"account-book-reminders-v1"))
  private val alias="account-book-reminders-v1"
  private val ks get()=KeyStore.getInstance("AndroidKeyStore").apply {load(null)}
  private fun key(create: Boolean): SecretKey {
    val existing=ks.getKey(alias,null) as? SecretKey
    if(existing!=null) return existing
    check(create)
    val generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore")
    generator.init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256).build())
    return generator.generateKey()
  }
  fun read(): JSONObject? {
    val bytes=try {file.openRead().use {input->
      check(input.channel.size() in 28L..393216L)
      input.readBytes()
    }} catch (_:java.io.FileNotFoundException) {return null}
    val cipher=Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE,key(false),GCMParameterSpec(128,bytes.copyOfRange(0,12)))
    return JSONObject(String(cipher.doFinal(bytes,12,bytes.size-12),Charsets.UTF_8))
  }
  fun write(state: JSONObject) {
    val plain=state.toString().toByteArray(Charsets.UTF_8)
    check(plain.size+28<=393216)
    val cipher=Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE,key(true))
    val iv=cipher.iv
    check(iv.size==12)
    val bytes=iv+cipher.doFinal(plain)
    val stream=file.startWrite()
    try {stream.write(bytes);file.finishWrite(stream)}
    catch (error:Exception){file.failWrite(stream);throw error}
  }
  fun clear() { try { ks.deleteEntry(alias) } finally { file.delete() } }
}
