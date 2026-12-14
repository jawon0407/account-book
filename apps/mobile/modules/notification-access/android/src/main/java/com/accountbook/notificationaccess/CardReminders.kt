package com.accountbook.notificationaccess

import android.app.Notification
import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.job.*
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.PersistableBundle
import org.json.JSONObject
import java.util.UUID

/** All local state transitions share one lock and stay out of the transaction pipeline. */
internal object CardReminders : SyntheticBillTarget {
  const val channel="card-payment-reminders"
  private const val firstJob=173410
  private const val maxDays=48
  private var app: Context?=null
  // Only a real activity resume can issue this one-use retry. Never survive process death.
  private var foregroundRetryKey: String?=null
  // Captured before the foreground server check; all mutations check/advance it under the same lock.
  private var writeEpoch=0
  private data class Mark(val version:Int,val enabled:Boolean)
  private data class Known(var zone:String?=null,var profile:Int=-1,var collector:Mark?=null,var consent:Mark?=null)
  // Foreground observations only. Eviction/foreground restart requires fresh reads before first opt-in.
  private val known=object:LinkedHashMap<Pair<String,String>,Known>(4,0.75f,true){
    override fun removeEldestEntry(eldest:MutableMap.MutableEntry<Pair<String,String>,Known>?)=size>4
  }
  @Synchronized fun writeTicket()=writeEpoch
  @Synchronized fun configureIfCurrent(epoch:Int,u:String,d:String,cv:Int,nv:Int,z:String,time:Int):Boolean =
    epoch==writeEpoch && time in 0..1439 && known[u to d]?.let {
      it.zone==z && it.collector==Mark(cv,true) && it.consent==Mark(nv,true)
    }==true && configure(u,d,cv,nv,z,time/60,time%60)
  fun initialize(context: Context) { synchronized(this){app=context.applicationContext} }
  private val ctx get()=checkNotNull(app)
  private val vault get()=BillVault(ctx)
  private val jobs get()=ctx.getSystemService(JobScheduler::class.java)
  private val notes get()=ctx.getSystemService(NotificationManager::class.java)
  private val supported get()=BuildConfig.SYNTHETIC_CAPTURE_ONLY && BuildConfig.BACKGROUND_CAPTURE_ENABLED
  @Synchronized fun displayStatus(context:Context):String {
    if(!supported) return "unsupported"
    initialize(context)
    return if(displayEnabled()) "allowed" else "blocked"
  }
  fun displayEnabled(): Boolean {
    if(!notes.areNotificationsEnabled()) return false
    return Build.VERSION.SDK_INT<26 || notes.getNotificationChannel(channel)?.importance!=NotificationManager.IMPORTANCE_NONE
  }
  private fun sourceAllowed(): Boolean {
    val component=ComponentName(ctx,NotificationAccessService::class.java)
    return if(Build.VERSION.SDK_INT>=27) notes.isNotificationListenerAccessGranted(component)
      else android.provider.Settings.Secure.getString(ctx.contentResolver,"enabled_notification_listeners")
        ?.split(':')?.any {ComponentName.unflattenFromString(it)==component}==true
  }
  private fun scope(state: JSONObject,u:String,d:String)=state.getString("userId")==u && state.getString("deviceId")==d
  @Synchronized fun preferences(u:String,d:String):Map<String,Any>? {
    if(!supported) return null
    val s=vault.read()?.takeIf {scope(it,u,d)} ?: return null
    val zone=s.getString("zone")
    val today=BillCalendar.dayAt(System.currentTimeMillis(),zone)
    val days=s.getJSONObject("days")
    val expected=days.keys().asSequence().filter {it>=today}.map(days::getJSONObject).filterNot {it.getBoolean("posted")}.toList()
    val pending=expected.isNotEmpty() && jobs.allPendingJobs.associate {it.id to it.extras.getString("key")}.let {accepted ->
      expected.any {accepted[it.getInt("job")]!=it.getString("key")}
    }
    return owner(s)+mapOf("hour" to s.getInt("hour"),"minute" to s.getInt("minute"),"zone" to zone,"schedulePending" to pending)
  }
  @Synchronized fun clearMatching(u:String,d:String,collector:Int,consent:Int) {
    if(!supported) return
    writeEpoch++
    val s=vault.read() ?: return
    if(scope(s,u,d) && (collector==0 || s.getInt("collectorVersion")==collector) &&
      (consent==0 || s.getInt("consentVersion")==consent)) clear()
  }
  @Synchronized fun observeAuthority(u:String,d:String,collector:Boolean,version:Int,active:Boolean) {
    if(!supported) return
    val k=known.getOrPut(u to d){Known()}
    val old=if(collector) k.collector else k.consent
    if(old!=null && (version<old.version || (version==old.version && !old.enabled && active)))return
    val mark=Mark(version,active)
    if(old!=mark){writeEpoch++;if(collector)k.collector=mark else k.consent=mark}
    maintain(u,d){s->
      val saved=s.getInt(if(collector) "collectorVersion" else "consentVersion")
      if(saved<version || (saved==version && !active)) clear()
    }
  }
  @Synchronized fun observeZone(u:String,d:String,zone:String,version:Int) {
    if(!supported || !BillCalendar.validZone(zone)) return
    val k=known.getOrPut(u to d){Known()}
    if(version<k.profile)return
    if(k.zone!=zone)writeEpoch++
    k.zone=zone;k.profile=version
    maintain(u,d){s->
      if(version<s.optInt("profileVersion",-1))return@maintain
      if(s.getString("zone")==zone) {
        if(s.optInt("profileVersion",-1)!=version){s.put("profileVersion",version);vault.write(s)}
        return@maintain
      }
      writeEpoch++
      s.put("zone",zone).put("profileVersion",version)
      val removed=persist(s,true) ?: error("Bill storage capacity reached")
      // New opaque tickets are durable. An OS refusal must leave the bills intact for reconciliation.
      reserveStoredBill {
        if(displayEnabled() && sourceAllowed()) applySchedule(s,removed)
        else {for(id in removed){jobs.cancel(id);notes.cancel(channel,id)};true}
      }
    }
  }
  private fun maintain(u:String,d:String,update:(JSONObject)->Unit) {
    val s=try {vault.read()} catch(e:Exception){cancelDeliveries();throw e} ?: return
    if(!scope(s,u,d))return
    maintainBillScope(::clear){update(s)}
  }
  @Synchronized fun detail(u:String,d:String,collector:Int,consent:Int,key:String):List<Map<String,String>>? {
    if(!supported || !displayEnabled() || !sourceAllowed()) return null
    val s=readUnexpired() ?: return null
    if(!scope(s,u,d) || collector!=s.getInt("collectorVersion") || consent!=s.getInt("consentVersion")) return null
    val day=dayFor(s,key) ?: return null
    if(day!=BillCalendar.dayAt(System.currentTimeMillis(),s.getString("zone")) ||
      !s.getJSONObject("days").getJSONObject(day).getBoolean("posted")) return null
    val events=s.getJSONObject("events")
    return events.keys().asSequence().map {events.getJSONObject(it)}.filter {it.getString("day")==day}
      .map {mapOf("issuer" to it.getString("issuer"),"day" to day,"amount" to it.getLong("amount").toString())}.toList()
  }
  @Synchronized fun configure(user:String,device:String,collector:Int,consent:Int,zone:String,hour:Int,minute:Int):Boolean {
    check(supported && UUID.fromString(user).toString()==user && UUID.fromString(device).toString()==device)
    require(collector>0 && consent>0 && BillCalendar.validZone(zone) && hour in 0..23 && minute in 0..59)
    writeEpoch++
    if(Build.VERSION.SDK_INT>=26) notes.createNotificationChannel(NotificationChannel(channel,"카드 결제일",NotificationManager.IMPORTANCE_DEFAULT))
    val old=vault.read()
    val same=old!=null && scope(old,user,device) && old.getInt("collectorVersion")==collector && old.getInt("consentVersion")==consent
    if(!displayEnabled() || !sourceAllowed()) return false
    if(!same && old!=null) clear()
    val state=(if(same) old else null) ?: JSONObject().put("userId",user).put("deviceId",device)
      .put("collectorVersion",collector).put("consentVersion",consent).put("days",JSONObject()).put("events",JSONObject())
    val timeChanged=state.optString("zone")!=zone || state.optInt("hour",-1)!=hour || state.optInt("minute",-1)!=minute
    state.put("zone",zone).put("hour",hour).put("minute",minute)
    known[user to device]?.takeIf {it.zone==zone}?.let {state.put("profileVersion",it.profile)}
    return persistAndSchedule(state,timeChanged)
  }
  @Synchronized override fun enabledZone(userId:String,deviceId:String,collector:Int,consent:Int):String? {
    if(!supported || app==null) return null
    return vault.read()?.takeIf {scope(it,userId,deviceId) && it.getInt("collectorVersion")==collector && it.getInt("consentVersion")==consent && displayEnabled() && sourceAllowed()}?.getString("zone")
  }
  @Synchronized override fun repair(userId:String,deviceId:String,collector:Int,consent:Int,eventKey:String) {
    if(!supported || app==null || !displayEnabled() || !sourceAllowed()) return
    val s=vault.read() ?: return
    if(scope(s,userId,deviceId) && s.getInt("collectorVersion")==collector && s.getInt("consentVersion")==consent &&
      BillEntries(s).received(eventKey)) schedule(s)
  }
  override fun accept(userId:String,deviceId:String,collector:Int,consent:Int,eventKey:String,bill:BillNotice) {
    record(userId,deviceId,collector,consent,eventKey,bill.issuer,BillChange.New(bill))
  }
  // A future verified source can supply a digest, never the actual card or statement number.
  // The NH parser has no such evidence and emits only New(..., null).
  sealed class BillChange {
    data class New(val bill:BillNotice,val reference:String?=null):BillChange()
    data class Revision(val reference:String,val replacement:BillNotice?):BillChange()
  }
  @Synchronized fun record(userId:String,deviceId:String,collector:Int,consent:Int,eventKey:String,issuer:String,change:BillChange): Boolean {
    if(!supported || app==null || issuer!="NH농협카드" || !displayEnabled() || !sourceAllowed()) return false
    val s=vault.read() ?: return false
    if(!scope(s,userId,deviceId) || s.getInt("collectorVersion")!=collector || s.getInt("consentVersion")!=consent) return false
    val entries=BillEntries(s)
    entries.forgetBefore(BillCalendar.dayAt(System.currentTimeMillis(),s.getString("zone")))
    val bill=when(change){is BillChange.New->change.bill; is BillChange.Revision->change.replacement}
    if(bill!=null && (bill.issuer!=issuer || BillCalendar.nextAt(bill.dueDate,s.getInt("hour"),s.getInt("minute"),s.getString("zone"),System.currentTimeMillis())==null)) return false
    val changed=when(change){
      is BillChange.New->entries.add(eventKey,change.bill,change.reference)
      is BillChange.Revision->entries.revise(eventKey,issuer,change.reference,change.replacement)
    }
    if(!changed && !entries.received(eventKey)) return false
    // A durable receipt does not prove that Android accepted its job. The scheduler
    // checks the opaque ticket, so a redelivery only repairs missing reservations.
    val removed=if(changed) checkNotNull(persist(s)) { "Bill storage capacity reached" } else emptyList()
    reserveStoredBill { applySchedule(s,removed) }
    return changed
  }
  private fun persistAndSchedule(s:JSONObject, timeChanged:Boolean=false): Boolean {
    val removed=persist(s,timeChanged) ?: return false
    return applySchedule(s,removed)
  }
  /** Remove only past home dates. This does not grant or request permission to publish. */
  private fun pruneExpired(s:JSONObject):Boolean {
    val today=BillCalendar.dayAt(System.currentTimeMillis(),s.getString("zone"))
    return BillEntries(s).pruneExpired(today,jobs::cancel) { id -> notes.cancel(channel,id) }
  }
  private fun readUnexpired():JSONObject? = vault.read()?.also { if(pruneExpired(it)) vault.write(it) }
  /** A non-null result means the encrypted receipt (and its job ticket) is durable. */
  private fun persist(s:JSONObject,timeChanged:Boolean=false):List<Int>? {
    pruneExpired(s)
    val needed=BillEntries(s).unannouncedDays()
    val days=s.getJSONObject("days")
    val removed=mutableListOf<Int>()
    for(day in days.keys().asSequence().toList()) {
      val d=days.getJSONObject(day)
      if(!d.getBoolean("posted") && day !in needed) {
        removed.add(d.getInt("job"));days.remove(day)
      } else if(timeChanged && !d.getBoolean("posted")) d.put("key",UUID.randomUUID().toString())
    }
    val used=days.keys().asSequence().map {days.getJSONObject(it).getInt("job")}.toMutableSet()
    for(day in needed.filterNot {days.has(it)}) {
      val id=(firstJob until firstJob+maxDays).firstOrNull {it !in used} ?: return null
      used.add(id)
      days.put(day,JSONObject().put("job",id).put("key",UUID.randomUUID().toString()).put("posted",false))
    }
    vault.write(s)
    return removed
  }
  private fun applySchedule(s:JSONObject,removed:List<Int>):Boolean {
    val days=s.getJSONObject("days")
    for(id in removed){jobs.cancel(id);notes.cancel(channel,id)}
    val events=s.getJSONObject("events")
    val activeDays=events.keys().asSequence().map {events.getJSONObject(it).getString("day")}.toSet()
    for(day in days.keys()) if(day !in activeDays) notes.cancel(channel,days.getJSONObject(day).getInt("job"))
    return schedule(s)
  }
  private fun schedule(s:JSONObject): Boolean {
    val days=s.getJSONObject("days");val now=System.currentTimeMillis()
    var ok=true
    for(day in days.keys()) {
      val d=days.getJSONObject(day);if(d.getBoolean("posted")) continue
      val id=d.getInt("job");val key=d.getString("key")
      if(d.optBoolean("foregroundOnly") && foregroundRetryKey!=key) continue
      // Replacing an already running job can invalidate the authority callback.
      if(jobs.getPendingJob(id)?.extras?.getString("key")==key) continue
      val at=BillCalendar.nextAt(day,s.getInt("hour"),s.getInt("minute"),s.getString("zone"),now) ?: continue
      val job=JobInfo.Builder(id,ComponentName(ctx,BillDueJob::class.java))
        .setMinimumLatency(maxOf(0L,at-now)).setExtras(PersistableBundle().apply {putString("key",key)}).build()
      if(jobs.schedule(job)!=JobScheduler.RESULT_SUCCESS) ok=false
    }
    return ok
  }
  @JvmOverloads @Synchronized fun reconcile(context:Context,clockChanged:Boolean=false) {
    initialize(context);if(!supported) return
    val s=readUnexpired() ?: return
    if(!displayEnabled() || !sourceAllowed()) return
    persistAndSchedule(s,clockChanged)
  }
  private fun dayFor(s:JSONObject,key:String)=s.getJSONObject("days").let {days->
    days.keys().asSequence().firstOrNull {days.getJSONObject(it).getString("key")==key}
  }
  @Synchronized fun resume(context:Context) {
    initialize(context)
    if(!supported) return
    val s=readUnexpired() ?: return
    if(!displayEnabled() || !sourceAllowed()) return
    val today=BillCalendar.dayAt(System.currentTimeMillis(),s.getString("zone"))
    val d=s.getJSONObject("days").optJSONObject(today)
    foregroundRetryKey=if(d!=null && d.optBoolean("foregroundOnly") && !d.getBoolean("posted")) {
      UUID.randomUUID().toString().also {d.put("key",it)}
    } else null
    persistAndSchedule(s)
  }
  @Synchronized fun pause() { foregroundRetryKey=null }
  private fun owner(s:JSONObject):Map<String,Any> = mapOf("userId" to s.getString("userId"),"deviceId" to s.getString("deviceId"),
    "collectorVersion" to s.getInt("collectorVersion"),"consentVersion" to s.getInt("consentVersion"))
  @Synchronized fun authority(key:String):Map<String,Any>? {
    if(!supported) return null
    val s=readUnexpired() ?: return null
    if(!displayEnabled() || !sourceAllowed()) return null
    val day=dayFor(s,key) ?: return null
    val d=s.getJSONObject("days").getJSONObject(day)
    val now=System.currentTimeMillis()
    if(d.getBoolean("posted") || (d.optBoolean("foregroundOnly") && foregroundRetryKey!=key) ||
      BillCalendar.nextAt(day,s.getInt("hour"),s.getInt("minute"),s.getString("zone"),now)!=now) return null
    // Consume before the network operation: timeout, cancellation or a dead process
    // must not turn a later boot or a different bill into another background attempt.
    d.put("foregroundOnly",true);vault.write(s);foregroundRetryKey=null
    return owner(s)
  }
  @Synchronized fun finish(key:String,expected:Map<String,Any>,verdict:String) {
    if(!supported || app==null) return
    val s=vault.read() ?: return;val day=dayFor(s,key) ?: return
    if(owner(s)!=expected) return
    // Definitive revocation cleans only this scope; it must not need permission to publish.
    if(verdict=="revoked") {clear();return}
    if(verdict!="allowed" || !displayEnabled() || !sourceAllowed()) return
    val now=System.currentTimeMillis()
    if(BillCalendar.nextAt(day,s.getInt("hour"),s.getInt("minute"),s.getString("zone"),now)!=now) return
    val d=s.getJSONObject("days").getJSONObject(day);if(d.getBoolean("posted") || !d.optBoolean("foregroundOnly")) return
    val intent=ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return
    intent.action=Intent.ACTION_VIEW
    intent.data=Uri.Builder().scheme("account-book-dev").encodedAuthority("").path("/").appendQueryParameter("bill",key).build()
    intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val tap=PendingIntent.getActivity(ctx,d.getInt("job"),intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    d.put("posted",true);vault.write(s) // prefer omission on process death over duplicate delivery
    @Suppress("DEPRECATION") val builder=if(Build.VERSION.SDK_INT>=26) Notification.Builder(ctx,channel) else Notification.Builder(ctx)
    notes.notify(channel,d.getInt("job"),builder.setSmallIcon(android.R.drawable.ic_dialog_info)
      .setContentTitle("오늘 결제 예정인 카드가 있어요").setContentIntent(tap).setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).build())
  }
  @Synchronized fun clear() {
    writeEpoch++
    if(!supported || app==null) return
    foregroundRetryKey=null
    try {vault.clear()} finally {cancelDeliveries()}
  }
  private fun cancelDeliveries() {
    for(i in firstJob until firstJob+maxDays){jobs.cancel(i);notes.cancel(channel,i)}
  }
}
