package com.accountbook.probe;

import android.app.Activity;
import android.app.Instrumentation;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.Context;
import android.os.Bundle;
import com.accountbook.notificationaccess.*;
import org.json.JSONObject;
import java.io.File;
import java.util.List;
import java.util.UUID;

/** Explicit ADB instrumentation in a separate fixture ID; no credential creation and no permission grants. */
public final class BillScenario extends Instrumentation {
  private Bundle args;
  private String intentStep;
  @Override public void onCreate(Bundle args) {super.onCreate(args); this.args=args;start();}
  private static void check(boolean ok) {if(!ok) throw new IllegalStateException();}
  @Override public void onStart() {
    Context c=getTargetContext();
    check(c.getPackageName().equals("com.accountbook.dev.reminderscenario"));
    Bundle out=new Bundle();
    try {
      if("vault".equals(args.getString("mode"))) testVault(c);
      else if("entries".equals(args.getString("mode"))) testEntries();
      else if("denied".equals(args.getString("mode"))) testDenied(c);
      else if("expiredResume".equals(args.getString("mode"))) testExpiryWithoutAccess(c,true);
      else if("expiredReconcile".equals(args.getString("mode"))) testExpiryWithoutAccess(c,false);
      else if("displayReadOnly".equals(args.getString("mode"))) testDisplayReadOnly(c);
      else if("offline".equals(args.getString("mode"))) testOffline(c);
      else if("missing".equals(args.getString("mode"))) testMissing(c);
      else if("resumeMissing".equals(args.getString("mode"))) testResumeMissing(c);
      else if("readFailure".equals(args.getString("mode"))) testReadFailure(c);
      else if("revokedWhileDenied".equals(args.getString("mode"))) testRevokedWhileDenied(c);
      else if("schedule".equals(args.getString("mode"))) testSchedule(c);
      else if("settings".equals(args.getString("mode"))) testSettings(c);
      else if("detailFixture".equals(args.getString("mode"))) testLocalDetail(c);
      else if("dueFromTestAccount".equals(args.getString("mode"))) addDueForTestUser(c);
      else if("postedIntent".equals(args.getString("mode"))) verifyPostedIntent(c);
      else throw new IllegalArgumentException();
      out.putString("result","passed");
    } catch(Exception e){out.putString("result","failed:"+e.getClass().getSimpleName());if(intentStep!=null)out.putString("fixtureStep",intentStep);}
    finish(Activity.RESULT_OK,out);
  }
  private static String digest(char ch) { return new String(new char[64]).replace('\0',ch); }
  private void testEntries() throws Exception {
    JSONObject days=new JSONObject(), rows=new JSONObject();
    JSONObject state=new JSONObject().put("days",days).put("events",rows);
    BillEntries ledger=new BillEntries(state);
    String issuer="NH농협카드", first="2030-01-12", second="2030-01-14";
    BillNotice before=new BillNotice(issuer,first,1000), after=new BillNotice(issuer,second,900);
    check(ledger.add(digest('a'),before,digest('1')));
    check(ledger.add(digest('b'),before,null));
    check(!ledger.revise(digest('c'),issuer,digest('2'),after));
    days.put(first,new JSONObject().put("posted",true));
    check(ledger.revise(digest('d'),issuer,digest('1'),after));
    check(!ledger.unannouncedDays().contains(second) && rows.length()==2);
    check(rows.getJSONObject(digest('b')).getLong("amount")==1000);
    check(!ledger.revise(digest('d'),issuer,digest('1'),null));
    check(ledger.revise(digest('e'),issuer,digest('1'),null));
    check(!ledger.add(digest('a'),before,digest('1')) && rows.length()==1);
    ledger.forgetBefore("2030-01-15");
    check(rows.length()==0 && state.getJSONObject("receipts").length()==0);
    for(int i=0;i<512;i++)
      check(ledger.add(String.format(java.util.Locale.ROOT,"%064x",i),before,null));
    String retry=digest('f'); boolean full=false;
    try {ledger.add(retry,after,null);} catch(IllegalStateException e){full=true;}
    check(full && !ledger.received(retry) && rows.length()==512);
    ledger.forgetBefore(second);check(ledger.add(retry,after,null));
    days.put(first,new JSONObject().put("posted",true).put("job",173410));
    days.put(second,new JSONObject().put("posted",false).put("job",173411));
    java.util.List<Integer> canceled=new java.util.ArrayList<>(), dismissed=new java.util.ArrayList<>();
    check(ledger.pruneExpired(second,id->{canceled.add(id);return kotlin.Unit.INSTANCE;},
      id->{dismissed.add(id);return kotlin.Unit.INSTANCE;}));
    check(canceled.equals(java.util.Collections.singletonList(173410)) && canceled.equals(dismissed) && days.has(second));
  }
  private void testDenied(Context c) {
    CardReminders r=CardReminders.INSTANCE; r.initialize(c);
    try {
      check(!r.configure(UUID.randomUUID().toString(),UUID.randomUUID().toString(),1,1,"Asia/Seoul",9,0));
      check(new BillVault(c).read()==null && c.getSystemService(JobScheduler.class).getAllPendingJobs().isEmpty());
    } finally { r.clear(); }
  }
  private void testDisplayReadOnly(Context c) {
    android.app.NotificationManager nm=c.getSystemService(android.app.NotificationManager.class);
    android.app.NotificationChannel channel=nm.getNotificationChannel("card-payment-reminders");
    String expected=nm.areNotificationsEnabled() && (channel==null ||
      channel.getImportance()!=android.app.NotificationManager.IMPORTANCE_NONE) ? "allowed" : "blocked";
    check(new BillVault(c).read()==null);
    for(int pass=0;pass<2;pass++) check(expected.equals(CardReminders.INSTANCE.displayStatus(c)));
    check((nm.getNotificationChannel("card-payment-reminders")==null)==(channel==null));
    check(new BillVault(c).read()==null && c.getSystemService(JobScheduler.class).getAllPendingJobs().isEmpty());
  }
  private void testExpiryWithoutAccess(Context c, boolean resume) throws Exception {
    CardReminders r=CardReminders.INSTANCE; r.initialize(c);
    check(!c.getSystemService(android.app.NotificationManager.class).isNotificationListenerAccessGranted(
      new android.content.ComponentName(c,NotificationAccessService.class)));
    String zone="Asia/Seoul", user=UUID.randomUUID().toString(), device=UUID.randomUUID().toString();
    long now=System.currentTimeMillis(); BillVault vault=new BillVault(c); JobScheduler jobs=c.getSystemService(JobScheduler.class);
    JSONObject days=new JSONObject(), state=new JSONObject().put("zone",zone).put("hour",9).put("minute",0)
      .put("userId",user).put("deviceId",device).put("collectorVersion",1).put("consentVersion",2)
      .put("events",new JSONObject()).put("days",days);
    String[] dates=new String[3], keys=new String[3];
    try {
      for(int i=0;i<3;i++){
        dates[i]=BillCalendar.INSTANCE.dayAt(now+(i-1)*86400000L,zone); keys[i]=UUID.randomUUID().toString();
        check(new BillEntries(state).add(digest((char)('a'+i)),new BillNotice("NH농협카드",dates[i],100+i),null));
        days.put(dates[i],new JSONObject().put("job",173410+i).put("posted",i==0).put("key",keys[i]));
        if(i!=1){
          android.os.PersistableBundle extras=new android.os.PersistableBundle();extras.putString("key",keys[i]);
          check(jobs.schedule(new JobInfo.Builder(173410+i,new android.content.ComponentName(c,BillDueJob.class))
            .setMinimumLatency(86400000L).setExtras(extras).build())==JobScheduler.RESULT_SUCCESS);
        }
      }
      state.getJSONObject("receipts").put(digest('d'),dates[0]); // canceled entry: only a receipt remains
      vault.write(state);
      for(int pass=0;pass<2;pass++){
        if(resume) r.resume(c); else r.reconcile(c,true);
        JSONObject saved=vault.read(), remaining=saved.getJSONObject("days");
        check(user.equals(saved.getString("userId")) && saved.getInt("consentVersion")==2);
        check(!remaining.has(dates[0]) && remaining.length()==2 && saved.getJSONObject("receipts").length()==2);
        check(saved.getJSONObject("events").length()==2 && !new BillEntries(saved).received(digest('a')));
        for(int i=1;i<3;i++) check(keys[i].equals(remaining.getJSONObject(dates[i]).getString("key")) &&
          new BillEntries(saved).received(digest((char)('a'+i))));
        check(jobs.getPendingJob(173410)==null && jobs.getPendingJob(173411)==null &&
          keys[2].equals(jobs.getPendingJob(173412).getExtras().getString("key")));
      }
    } finally {r.clear();}
  }
  private void testMissing(Context c) throws Exception {
    CardReminders r=CardReminders.INSTANCE; r.initialize(c);
    String u=UUID.randomUUID().toString(), d=UUID.randomUUID().toString();
    try {
      check(r.configure(u,d,1,1,"Asia/Seoul",9,0));
      BillNotice bill=new BillNotice("NH농협카드",BillCalendar.INSTANCE.dayAt(System.currentTimeMillis()+86400000L,"Asia/Seoul"),1500);
      r.accept(u,d,1,1,digest('a'),bill);
      JobScheduler jobs=c.getSystemService(JobScheduler.class);
      JobInfo pending=jobs.getAllPendingJobs().get(0);
      jobs.cancel(pending.getId()); // Simulate the durable-receipt / missing-system-job boundary.
      r.accept(u,d,1,1,digest('a'),bill);
      check(jobs.getPendingJob(pending.getId())!=null && new BillVault(c).read().getJSONObject("events").length()==1);
    } finally {r.clear();}
  }
  private void testOffline(Context c) throws Exception {
    CardReminders r=CardReminders.INSTANCE; r.initialize(c);
    String u=UUID.randomUUID().toString(), d=UUID.randomUUID().toString();
    try {
      check(r.configure(u,d,1,1,"Asia/Seoul",0,0));
      // Start with an encrypted pending bill today, before any system job is enqueued.
      // Return an unavailable verdict; never forge permission to post a notification.
      String today=BillCalendar.INSTANCE.dayAt(System.currentTimeMillis(),"Asia/Seoul");
      String key=UUID.randomUUID().toString();
      BillVault vault=new BillVault(c); JSONObject s=vault.read();
      new BillEntries(s).add(digest('a'),new BillNotice("NH농협카드",today,1500),null);
      s.getJSONObject("days").put(today,new JSONObject().put("posted",false).put("job",173410).put("key",key));
      vault.write(s);
      java.util.Map<String,Object> owner=r.authority(key); check(owner!=null);
      r.finish(key,owner,"unavailable");r.reconcile(c);
      check(c.getSystemService(JobScheduler.class).getAllPendingJobs().isEmpty());
      check(!vault.read().getJSONObject("days").getJSONObject(today).getBoolean("posted"));
      check(r.authority(key)==null); // reboot, stale job or notification replay cannot retry
      synchronized(r) { // prevent the synthetic JobService from racing the receipt assertions
        r.resume(c);
        JobScheduler jobs=c.getSystemService(JobScheduler.class);
        JobInfo one=jobs.getPendingJob(173410);check(one!=null);
        String retry=one.getExtras().getString("key");
        check(!retry.equals(key) && r.authority(key)==null);
        r.pause();check(r.authority(retry)==null); // left before the Android job ran
        r.resume(c);
        retry=jobs.getPendingJob(173410).getExtras().getString("key");
        check(r.authority(retry)!=null && r.authority(retry)==null); // one read, not a new capture
        r.finish(retry,owner,"unavailable");jobs.cancel(173410);r.reconcile(c,true);
        check(jobs.getAllPendingJobs().isEmpty());
      }
    } finally {r.clear();}
  }
  private void testResumeMissing(Context c) throws Exception {
    CardReminders r=CardReminders.INSTANCE; r.initialize(c);
    String u=UUID.randomUUID().toString(), d=UUID.randomUUID().toString();
    try {
      check(r.configure(u,d,1,1,"Asia/Seoul",9,0));
      BillNotice bill=new BillNotice("NH농협카드",BillCalendar.INSTANCE.dayAt(System.currentTimeMillis()+86400000L,"Asia/Seoul"),1500);
      r.accept(u,d,1,1,digest('a'),bill);
      JobScheduler jobs=c.getSystemService(JobScheduler.class);
      int id=jobs.getAllPendingJobs().get(0).getId();jobs.cancel(id);
      r.resume(c);
      check(jobs.getPendingJob(id)!=null && new BillVault(c).read().getJSONObject("events").length()==1);
    } finally {r.clear();}
  }
  private void testReadFailure(Context c) throws Exception {
    CardReminders r=CardReminders.INSTANCE; r.initialize(c);
    String u=UUID.randomUUID().toString(), d=UUID.randomUUID().toString();
    try {
      check(r.configure(u,d,1,1,"Asia/Seoul",9,0));
      java.nio.file.Path file=new File(c.getNoBackupFilesDir(),"account-book-reminders-v1").toPath();
      byte[] original=java.nio.file.Files.readAllBytes(file), corrupt=original.clone();
      corrupt[corrupt.length-1]^=1;java.nio.file.Files.write(file,corrupt);
      boolean reported=false;try {r.enabledZone(u,d,1,1);} catch(Exception expected){reported=true;}
      check(reported);java.nio.file.Files.write(file,original);check("Asia/Seoul".equals(r.enabledZone(u,d,1,1)));
    } finally {r.clear();}
  }
  private void testRevokedWhileDenied(Context c) throws Exception {
    CardReminders r=CardReminders.INSTANCE; r.initialize(c);
    // This scenario is run only once the user turns off listener access (no grants here).
    check(!c.getSystemService(android.app.NotificationManager.class).isNotificationListenerAccessGranted(
      new android.content.ComponentName(c,NotificationAccessService.class)));
    String u=UUID.randomUUID().toString(), d=UUID.randomUUID().toString(), key=UUID.randomUUID().toString();
    String today=BillCalendar.INSTANCE.dayAt(System.currentTimeMillis(),"Asia/Seoul");
    BillVault vault=new BillVault(c);
    JobScheduler jobs=c.getSystemService(JobScheduler.class);
    try {
      JSONObject s=new JSONObject().put("userId",u).put("deviceId",d).put("collectorVersion",1).put("consentVersion",2)
        .put("zone","Asia/Seoul").put("hour",0).put("minute",0).put("events",new JSONObject()).put("days",new JSONObject());
      new BillEntries(s).add(digest('a'),new BillNotice("NH농협카드",today,1500),null);
      s.getJSONObject("days").put(today,new JSONObject().put("posted",false).put("foregroundOnly",true).put("job",173410).put("key",key));
      vault.write(s);
      android.os.PersistableBundle extras=new android.os.PersistableBundle();extras.putString("key",key);
      check(jobs.schedule(new JobInfo.Builder(173410,new android.content.ComponentName(c,BillDueJob.class))
        .setMinimumLatency(86400000L).setExtras(extras).build())==JobScheduler.RESULT_SUCCESS);
      java.util.Map<String,Object> owner=new java.util.HashMap<>();owner.put("deviceId",d);
      owner.put("collectorVersion",1);owner.put("consentVersion",2);owner.put("userId",UUID.randomUUID().toString());
      r.finish(key,owner,"revoked");check(vault.read()!=null && jobs.getPendingJob(173410)!=null);
      owner.put("userId",u);r.finish(UUID.randomUUID().toString(),owner,"revoked");
      check(vault.read()!=null && jobs.getPendingJob(173410)!=null);
      r.finish(key,owner,"revoked");check(vault.read()==null && jobs.getPendingJob(173410)==null);
    } finally {r.clear();}
  }
  private void testVault(Context c) throws Exception {
    BillVault vault=new BillVault(c);
    File file=new File(c.getNoBackupFilesDir(),"account-book-reminders-v1");
    try {
      String sentinel="SYNTHETIC-"+UUID.randomUUID();
      vault.write(new JSONObject().put("test",sentinel));
      check(sentinel.equals(new BillVault(c).read().getString("test")));
      byte[] raw=java.nio.file.Files.readAllBytes(file.toPath());
      check(!new String(raw,java.nio.charset.StandardCharsets.ISO_8859_1).contains(sentinel));
      raw[raw.length-1]^=1;
      java.nio.file.Files.write(file.toPath(),raw);
      boolean denied=false;try {vault.read();} catch(Exception expected){denied=true;}
      check(denied);
    } finally {vault.clear();}
    check(!file.exists() && vault.read()==null);
  }
  /** Prepare a synthetic bill only AFTER explicit opt-in. The real OS job still has to verify
   * server authority and publish, and the app independently rechecks on tap. No authority is seeded. */
  private void addDueForTestUser(Context c) throws Exception {
    CardReminders r=CardReminders.INSTANCE;r.initialize(c);
    JSONObject s=new BillVault(c).read();check(s!=null);
    String u=s.getString("userId"),d=s.getString("deviceId"),z=s.getString("zone");
    check(u.equals("123e4567-e89b-42d3-a456-426614174001"));
    int cv=s.getInt("collectorVersion"),nv=s.getInt("consentVersion");
    check(z.equals(r.enabledZone(u,d,cv,nv)));
    String today=BillCalendar.INSTANCE.dayAt(System.currentTimeMillis(),z);
    r.accept(u,d,cv,nv,digest('9'),new BillNotice("NH농협카드",today,12300));
    check(new BillVault(c).read().getJSONObject("days").has(today));
  }
  private void verifyPostedIntent(Context c) throws Exception {
    // Exercise the actual PendingIntent, not a rebuilt deep link. Never inspect the system shade.
    // This proves app routing and rendered details, NOT physical visibility or a human tap.
    intentStep="locate_posted_fixture";
    android.app.PendingIntent tap=null;
    for (android.service.notification.StatusBarNotification n:
        c.getSystemService(android.app.NotificationManager.class).getActiveNotifications()) {
      if (n.getId()==173410 && CardReminders.channel.equals(n.getTag())) tap=n.getNotification().contentIntent;
    }
    if(tap==null || !c.getPackageName().equals(tap.getCreatorPackage())) throw new IllegalStateException("no fixture notification");
    intentStep="wait_for_signed_in_ledger";
    Activity activity=startActivitySync(c.getPackageManager().getLaunchIntentForPackage(c.getPackageName()));
    if (!awaitView(activity,"관리",false)) throw new IllegalStateException("fixture ledger not ready");
    intentStep="dispatch_and_render_detail";
    tap.send();
    if (!awaitView(activity,"12,300원",true)) throw new IllegalStateException("authorized fixture detail not rendered");
  }
  private boolean awaitView(Activity activity,String value,boolean amount) throws InterruptedException {
    long until=android.os.SystemClock.elapsedRealtime()+16000;
    do {
      boolean[] shown={false};
      runOnMainSync(()->shown[0]=activity.hasWindowFocus() && findText(activity.getWindow().getDecorView(),value,amount));
      if(shown[0])return true;
      android.os.SystemClock.sleep(150);
    } while(android.os.SystemClock.elapsedRealtime()<until);
    return false;
  }
  private boolean findText(android.view.View v,String value,boolean amount) {
    if(!v.isShown())return false;
    if(v instanceof android.widget.TextView){
      String text=((android.widget.TextView)v).getText().toString();
      if(amount ? text.contains("NH농협카드") && text.endsWith(value) : value.equals(text))return true;
    }
    if(v instanceof android.view.ViewGroup){
      android.view.ViewGroup group=(android.view.ViewGroup)v;
      for(int i=0;i<group.getChildCount();i++)if(findText(group.getChildAt(i),value,amount))return true;
    }
    return false;
  }
  /** Tests local read boundaries only; never presents a fabricated server verdict to the app. */
  private void testLocalDetail(Context c) throws Exception {
    CardReminders r=CardReminders.INSTANCE;r.initialize(c);
    String u=UUID.randomUUID().toString(),d=UUID.randomUUID().toString(),zone="Asia/Seoul";
    try {
      check(r.configure(u,d,1,2,zone,9,0));
      String today=BillCalendar.INSTANCE.dayAt(System.currentTimeMillis(),zone), ticket=UUID.randomUUID().toString();
      BillVault vault=new BillVault(c);JSONObject state=vault.read();BillEntries entries=new BillEntries(state);
      check(entries.add(digest('a'),new BillNotice("NH농협카드",today,1100),digest('1')));
      state.getJSONObject("days").put(today,new JSONObject().put("key",ticket).put("job",173410).put("posted",false));
      vault.write(state);check(r.detail(u,d,1,2,ticket)==null);
      state.getJSONObject("days").getJSONObject(today).put("posted",true);
      check(entries.revise(digest('b'),"NH농협카드",digest('1'),new BillNotice("NH농협카드",today,1500)));
      vault.write(state);
      check(r.detail(d,u,1,2,ticket)==null && r.detail(u,d,1,1,ticket)==null);
      java.util.List<java.util.Map<String,String>> rows=r.detail(u,d,1,2,ticket);
      check(rows!=null && rows.size()==1 && "1500".equals(rows.get(0).get("amount")));
      r.clearMatching(u,d,1,2);check(r.detail(u,d,1,2,ticket)==null);
    } finally {r.clear();}
  }
  private void testSettings(Context c) throws Exception {
    CardReminders r=CardReminders.INSTANCE;r.initialize(c);
    String u=UUID.randomUUID().toString(),d=UUID.randomUUID().toString(),zone="Asia/Seoul";
    try {
      r.observeAuthority(u,d,true,1,true);r.observeAuthority(u,d,false,2,true);r.observeZone(u,d,zone,1);
      int stale=r.writeTicket();
      r.observeAuthority(u,d,true,3,true);
      check(!r.configureIfCurrent(stale,u,d,1,2,zone,540));
      stale=r.writeTicket();r.observeZone(u,d,"America/New_York",2);r.observeZone(u,d,zone,1);
      check(!r.configureIfCurrent(stale,u,d,3,2,zone,540) && !r.configureIfCurrent(r.writeTicket(),u,d,3,2,zone,540));
      r.observeZone(u,d,zone,3);
      stale=r.writeTicket();
      r.clearMatching(u,d,1,1);
      check(!r.configureIfCurrent(stale,u,d,1,1,zone,540));
      check(r.configureIfCurrent(r.writeTicket(),u,d,3,2,zone,545));
      String day=BillCalendar.INSTANCE.dayAt(System.currentTimeMillis()+2*86400000L,zone);
      r.accept(u,d,3,2,digest('a'),new BillNotice("NH농협카드",day,1200));
      BillVault v=new BillVault(c);
      String old=v.read().getJSONObject("days").getJSONObject(day).getString("key");
      r.observeZone(u,d,"America/New_York",4);
      r.observeZone(u,d,zone,1);
      JSONObject current=v.read();
      check("America/New_York".equals(current.getString("zone")) && current.getInt("minute")==5);
      check(!old.equals(current.getJSONObject("days").getJSONObject(day).getString("key")));
      check(r.detail(u,d,3,2,old)==null && r.preferences(d,u)==null);
      r.observeAuthority(u,d,true,2,false);
      check(r.preferences(u,d)!=null);
      stale=r.writeTicket();
      r.observeAuthority(u,d,true,4,false);
      check(r.preferences(u,d)==null && !r.configureIfCurrent(stale,u,d,3,2,zone,545));
      check(c.getSystemService(JobScheduler.class).getAllPendingJobs().isEmpty());
    } finally {r.clear();}
  }
  private void testSchedule(Context c) throws Exception {
    CardReminders r=CardReminders.INSTANCE; r.initialize(c);
    String u=UUID.randomUUID().toString(), d=UUID.randomUUID().toString();
    try {
      check(r.configure(u,d,1,1,"Asia/Seoul",9,0));
      String day=BillCalendar.INSTANCE.dayAt(System.currentTimeMillis()+86400000L,"Asia/Seoul");
      BillNotice bill=new BillNotice("NH농협카드",day,12000);
      String a=new String(new char[64]).replace('\0','a'), b=a.replace('a','b');
      r.accept(u,d,1,1,a,bill);r.accept(u,d,1,1,a,bill);r.accept(u,d,1,1,b,bill);
      r.accept(u,d,1,2,a.replace('a','c'),bill);
      r.reconcile(c);
      JSONObject state=new BillVault(c).read();
      check(state.getJSONObject("events").length()==2 && state.getJSONObject("days").length()==1);
      List<JobInfo> all=c.getSystemService(JobScheduler.class).getAllPendingJobs();
      check(all.size()==1 && all.get(0).getExtras().size()==1);
      UUID.fromString(all.get(0).getExtras().getString("key"));
      String firstKey=all.get(0).getExtras().getString("key");
      check(r.configure(u,d,1,1,"Asia/Seoul",9,0));
      JobScheduler scheduler=c.getSystemService(JobScheduler.class);
      int jobId=all.get(0).getId();
      check(firstKey.equals(scheduler.getPendingJob(jobId).getExtras().getString("key")));
      check(r.configure(u,d,1,1,"Asia/Seoul",10,0));
      check(!firstKey.equals(scheduler.getPendingJob(jobId).getExtras().getString("key")));
      // The durable new time can coexist with the previous ticket, or with no accepted job.
      // Re-create both observable post-refusal states using only this fixture's job.
      check(scheduler.schedule(all.get(0))==JobScheduler.RESULT_SUCCESS);
      check(Boolean.TRUE.equals(r.preferences(u,d).get("schedulePending")));
      scheduler.cancel(jobId);
      check(Boolean.TRUE.equals(r.preferences(u,d).get("schedulePending")));
      check(((Number)r.preferences(u,d).get("hour")).intValue()==10);
      r.reconcile(c);
      check(Boolean.FALSE.equals(r.preferences(u,d).get("schedulePending")));
      check(scheduler.getAllPendingJobs().size()==1);
    } finally {r.clear();}
    check(c.getSystemService(JobScheduler.class).getAllPendingJobs().isEmpty());
  }
}
