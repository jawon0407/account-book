package com.accountbook.syntheticprobe;

import android.Manifest;
import android.app.*;
import android.app.job.*;
import android.content.*;
import android.os.*;
import android.widget.*;
import java.util.UUID;

public final class ProbeActivity extends Activity {
    static volatile boolean visible;
    static volatile long entry;
    static final String MODEL = "probe.litertlm";
    static final int JOB = 63024;
    private TextView status, details;
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        ScrollView scroll = new ScrollView(this);
        LinearLayout stack = new LinearLayout(this);
        stack.setOrientation(LinearLayout.VERTICAL); stack.setPadding(36,64,36,36);
        status = new TextView(this); stack.addView(status);
        Button start = new Button(this); start.setText("합성 KB 알림 1건 시험 예약");
        start.setOnClickListener(v -> arm()); stack.addView(start);
        Button stop = new Button(this); stop.setText("시험 취소");
        stop.setOnClickListener(v -> {
            ProbeJob.lastDetails="";
            getSharedPreferences("probe",0).edit().remove("run").putString("status","취소됨").commit();
            getSystemService(JobScheduler.class).cancel(JOB);
            getSystemService(NotificationManager.class).cancelAll(); render();
        }); stack.addView(stop);
        details = new TextView(this); details.setSaveEnabled(false); stack.addView(details);
        scroll.addView(stack); setContentView(scroll);
    }
    @Override protected void onStart() { super.onStart(); entry++; visible=true; render(); }
    @Override protected void onStop() { visible=false; super.onStop(); }
    private void render() {
        status.setText("가계부 · 오프라인 합성 AI 시험\n\nUSB를 뽑고 예약한 뒤 홈으로 나가세요. 3분 뒤 앱을 다시 열어 결과를 확인하세요. 실제 은행 알림 접근은 필요 없습니다.\n\n" +
            getSharedPreferences("probe",0).getString("status","미실행"));
        details.setText("\n개발자용 · 최근 합성 시험 상세\n\n" + (ProbeJob.lastDetails.isEmpty()
            ? "표시할 응답이 없습니다. 새 시험을 완료해 주세요. 상세는 앱 프로세스가 종료되면 지워집니다."
            : ProbeJob.lastDetails));
    }
    private void arm() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 71); return;
        }
        if (!getFileStreamPath(MODEL).isFile()) { status.setText("시험 모델이 설치되지 않았어요."); return; }
        if (ProbeJob.wired(this)) { status.setText("USB를 먼저 분리해 주세요."); return; }
        String run=UUID.randomUUID().toString();
        ProbeJob.lastDetails="";
        PersistableBundle extras=new PersistableBundle(); extras.putString("run",run);
        long now=SystemClock.elapsedRealtime();
        extras.putLong("latestStart",now+180_000);
        getSharedPreferences("probe",0).edit().putString("run",run).putString("status","예약됨 · 홈으로 나가 주세요.").commit();
        int ok=getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(JOB,new ComponentName(this,ProbeJob.class))
            .setExtras(extras).setMinimumLatency(15_000).setOverrideDeadline(30_000).build());
        if(ok!=JobScheduler.RESULT_SUCCESS) getSharedPreferences("probe",0).edit().remove("run").putString("status","예약 거절").commit();
        render();
    }
}
