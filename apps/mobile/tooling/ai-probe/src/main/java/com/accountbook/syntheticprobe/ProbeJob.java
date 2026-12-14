package com.accountbook.syntheticprobe;

import android.app.*;
import android.app.job.*;
import android.content.*;
import android.os.*;
import android.webkit.*;
import com.google.ai.edge.litertlm.*;
import org.json.JSONObject;
import java.io.*;
import java.security.*;
import java.util.Locale;

/** Debug-only private job. No listener permission, accounts, network or ledger writer. */
public final class ProbeJob extends JobService {
    private final Handler main = new Handler(Looper.getMainLooper());
    private Trial live;
    // Only the last completed synthetic trial, in this process. Accessed on the main thread.
    static String lastDetails = "";
    static boolean wired(Context context) {
        Intent b=context.registerReceiver(null,new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        return b==null || (b.getIntExtra(BatteryManager.EXTRA_PLUGGED,0) & BatteryManager.BATTERY_PLUGGED_USB)!=0;
    }
    @Override public boolean onStartJob(JobParameters job) {
        String id=job.getExtras().getString("run");
        if(id==null || !id.equals(getSharedPreferences("probe",0).getString("run",""))) return false;
        Trial t=new Trial(job,id); live=t;
        if(!t.ok() || t.start >= job.getExtras().getLong("latestStart")) { t.done("조건 미충족 · 모델·USB·백그라운드·예약 유효시간 확인"); return false; }
        main.post(t::post); main.postDelayed(()->t.done("시간 초과 · 단독 판독 미확인"),120_000); return true;
    }
    @Override public boolean onStopJob(JobParameters job) {
        Trial t=live; if(t!=null) { t.clean("Android가 작업을 중지했어요."); } return false;
    }
    private final class Trial {
        final JobParameters job;
        final String id;
        final long start=SystemClock.elapsedRealtime(), deadline=start+120_000;
        final long backgroundEntry=ProbeActivity.entry;
        final File model=getFileStreamPath(ProbeActivity.MODEL);
        final NotificationManager nm=getSystemService(NotificationManager.class);
        final SecureRandom random=new SecureRandom();
        final boolean income=random.nextBoolean();
        final int gold=(1+random.nextInt(80))*100;
        final long balance=93000;
        final String payee=new String[]{"모의상점","시험체육관","합성가게"}[random.nextInt(3)];
        volatile boolean current=true, called, responded, oversized;
        volatile long inferMs;
        volatile String failure="판독 보류";
        volatile String responsePreview;
        String frame;
        WebView web;
        Trial(JobParameters j,String s){ job=j; id=s; }
        boolean ok() {
            boolean same=current && backgroundEntry==ProbeActivity.entry && id.equals(getSharedPreferences("probe",0).getString("run",""));
            return ProbeGate.eligible(model.isFile(),wired(ProbeJob.this),ProbeActivity.visible,same,SystemClock.elapsedRealtime(),deadline);
        }
        void post() {
            if(!ok()) {done("시험 조건이 바뀌었어요.");return;}
            try {
                nm.createNotificationChannel(new NotificationChannel("fixture","시험 알림",NotificationManager.IMPORTANCE_LOW));
                if(!nm.areNotificationsEnabled() || nm.getNotificationChannel("fixture").getImportance()==NotificationManager.IMPORTANCE_NONE) {done("시험 앱 자체 알림이 꺼져 있어요.");return;}
                String kind=income?"전자금융입금":"오픈뱅킹출금";
                String body=payee+" "+kind+" "+String.format(Locale.US,"%,d원 잔액 %,d원",gold,balance);
                nm.notify(id,1,new Notification.Builder(ProbeJob.this,"fixture").setSmallIcon(android.R.drawable.ic_dialog_info)
                    .setContentTitle("합성 KB 거래").setContentText(body).setOnlyAlertOnce(true).build());
                main.postDelayed(()->readPosted(0),250);
            } catch(Exception ignored){done("합성 알림 게시 실패");}
        }
        void readPosted(int tries) {
            if(!ok()){done("시험 조건이 바뀌었어요."); return;}
            try {
                for(var n:nm.getActiveNotifications()) {
                    if(!getPackageName().equals(n.getPackageName()) || !id.equals(n.getTag()) || n.getId()!=1) continue;
                    Bundle e=n.getNotification().extras;
                    frame=new JSONObject().put("title",e.getCharSequence(Notification.EXTRA_TITLE).toString())
                        .put("body",e.getCharSequence(Notification.EXTRA_TEXT).toString()).toString();
                    launch();return;
                }
                if(tries<8) main.postDelayed(()->readPosted(tries+1),250); else done("게시한 합성 알림을 확인하지 못했어요.");
            } catch(Exception ignored){ done("합성 알림 읽기 실패"); }
        }
        void launch() throws IOException {
            // No external pages, assets or navigation. Evaluate the packaged graph in a secure JS context.
            String js;
            try(InputStream in=getAssets().open("graph.js"); ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buf=new byte[8192];int n;while((n=in.read(buf))!=-1)out.write(buf,0,n);js=out.toString("UTF-8");
            }
            web=new WebView(ProbeJob.this);
            web.getSettings().setJavaScriptEnabled(true);
            web.getSettings().setBlockNetworkLoads(true); web.getSettings().setAllowFileAccess(false); web.getSettings().setAllowContentAccess(false);
            web.addJavascriptInterface(new Bridge(this),"Probe");
            web.setWebViewClient(new WebViewClient(){
                @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
                @Override public void onPageFinished(WebView v,String u){
                    if(ok() && "https://probe.invalid/".equals(u)) v.evaluateJavascript(js,null);
                }
            });
            web.loadDataWithBaseURL("https://probe.invalid/","<html><meta charset='utf-8'></html>","text/html","UTF-8",null);
        }
        String predict() {
            if(called || !ok()) return "null";
            called=true; long begin=SystemClock.elapsedRealtime();
            try {
                MessageDigest h=MessageDigest.getInstance("SHA-256");
                try(InputStream in=new FileInputStream(model)){ byte[] b=new byte[131072];int n;while((n=in.read(b))!=-1) h.update(b,0,n); }
                StringBuilder hex=new StringBuilder(); for(byte b:h.digest())hex.append(String.format(Locale.ROOT,"%02x",b&255));
                if(!"2df6821ec12702dafd33915e7a1a1adc7c4b053f3672fd9555dfaf3a114c4139".contentEquals(hex)) {failure="시험 모델 해시 불일치";return "null";}
                if(!ok()) return "null";
                try(Engine engine=new Engine(new EngineConfig(model.getAbsolutePath(),new Backend.CPU(),null,null,512,null,getCacheDir().getAbsolutePath()))) {
                    engine.initialize();
                    if(!ok())return "null";
                    try(Conversation chat=engine.createConversation(new ConversationConfig())) {
                        String prompt="Extract one completed bank movement from this synthetic Korean notification. Return just a JSON object with direction (IN for 입금 or OUT for 출금), amountKrw (transaction amount, never 잔액, an integer), counterparty (observed name). No markdown. Notification: "+frame;
                        com.google.ai.edge.litertlm.Message m=chat.sendMessage(prompt);
                        StringBuilder s=new StringBuilder();for(Content c:m.getContents().getContents())if(c instanceof Content.Text)s.append(((Content.Text)c).getText());
                        responded=true;inferMs=SystemClock.elapsedRealtime()-begin;
                        oversized=s.length()>=ProbeReport.RESPONSE_LIMIT;
                        responsePreview=ProbeReport.preview(s.toString());
                        return ok() && !oversized ? s.toString().trim() : "null";
                    }
                }
            } catch(Exception | LinkageError ignored){failure="기기 모델 초기화 또는 추론 실패";return "null";}
        }
        void score(String raw,String kind,String typed,String route) {
            if(!ok()){done("시험 조건 변경 또는 시간 초과 · 판독 미확인");return;}
            boolean pass=false;
            try{
                JSONObject obj=new JSONObject(raw);
                pass=ok() && called && responded && "ON_DEVICE_AI".equals(obj.optString("source"))
                    && "STORE".equals(obj.optString("decision")) && (income?"IN":"OUT").equals(obj.optString("direction"))
                    && gold==obj.optLong("amountKrw",-1) && payee.equals(obj.optString("counterparty"));
            }catch(Exception ignored){}
            String reason=failure;
            if(responded && !pass) {
                JSONObject c=null;
                if("TYPED".equals(kind)) try{c=new JSONObject(typed);}catch(Exception ignored){kind="NONE";}
                reason=ProbeFeedback.reason(oversized?"OVERSIZE":kind,c==null?null:c.optString("direction"),
                    c==null?-1:c.optLong("amountKrw",-1), c==null||c.isNull("counterparty")?null:c.optString("counterparty"),
                    income?"IN":"OUT", gold, payee, balance);
            }
            if (responded && responsePreview != null) {
                String expected="direction="+(income?"IN":"OUT")+", amountKrw="+gold+", counterparty="+payee;
                lastDetails=ProbeReport.render(frame,responsePreview,oversized?"NONE":route,
                    oversized?"OVERSIZE":kind,typed,raw,expected);
            }
            done(pass?"통과 · 기기 AI + LangGraph · 방향·금액·상대명 일치 · "+inferMs+" ms · "+processPeak():
                (responded?"모델 응답 있음 · "+reason:failure));
        }
        void done(String result){if(clean(result))jobFinished(job,false);}
        boolean clean(String result){
            if(!current)return false;current=false;
            if(live==this)live=null;
            var p=getSharedPreferences("probe",0);
            if(id.equals(p.getString("run","")))p.edit().remove("run").putString("status",result).commit();
            nm.cancel(id,1);
            if(web!=null) {web.removeJavascriptInterface("Probe");web.destroy();web=null;}
            return true;
        }
    }
    static String processPeak() {
        try(BufferedReader r=new BufferedReader(new FileReader("/proc/self/status"))) {
            for(String s;(s=r.readLine())!=null;) if(s.startsWith("VmHWM:"))return "프로세스 최대 RSS "+s.substring(6).trim();
        }catch(IOException ignored){}
        return "최대 RSS 미측정";
    }
    public final class Bridge {
        private final Trial t;
        Bridge(Trial trial){t=trial;}
        @JavascriptInterface public boolean active(){return t.ok();}
        @JavascriptInterface public String frame(){return t.ok()?t.frame:"{}";}
        @JavascriptInterface public void requestInference(){
            new Thread(()->{
                String answer=t.predict();
                main.post(()->{if(t.web!=null && t.ok())
                    t.web.evaluateJavascript("globalThis.receiveProbeAnswer("+JSONObject.quote(answer)+")",null);});
            },"synthetic-local-model").start();
        }
        @JavascriptInterface public void finish(String value,String kind,String candidate,String route){main.post(()->t.score(value,kind,candidate,route));}
    }
}
