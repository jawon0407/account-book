package com.accountbook.notificationaccess;

import android.content.Context;
import com.google.ai.edge.litertlm.Backend;
import com.google.ai.edge.litertlm.Content;
import com.google.ai.edge.litertlm.Conversation;
import com.google.ai.edge.litertlm.ConversationConfig;
import com.google.ai.edge.litertlm.Engine;
import com.google.ai.edge.litertlm.EngineConfig;
import java.io.File;
import java.io.FileInputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.Future;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.BooleanSupplier;

/** Loaded only in the explicit synthetic-ledger variant. No network or public model lookup. */
final class SyntheticQwenModel {
  private static final long MODEL_SIZE = 347251840L;
  private static final String MODEL_SHA = "2df6821ec12702dafd33915e7a1a1adc7c4b053f3672fd9555dfaf3a114c4139";
  private static final ThreadPoolExecutor worker = new ThreadPoolExecutor(
    0, 1, 10, TimeUnit.SECONDS, new SynchronousQueue<>());

  static String infer(Context context, String prompt, BooleanSupplier current) {
    if (prompt == null || prompt.length() > 4096 || !current.getAsBoolean()) return null;
    Future<String> result;
    try { result = worker.submit(() -> predict(context, prompt, current)); }
    catch (RuntimeException busy) { return null; }
    try {
      while (current.getAsBoolean()) {
        try { return result.get(100, TimeUnit.MILLISECONDS); }
        catch (TimeoutException pending) { /* generation and deadline are checked again */ }
      }
    } catch (InterruptedException stopped) { Thread.currentThread().interrupt(); }
    catch (Exception failed) { /* no raw model or exception content is reported */ }
    finally { result.cancel(true); }
    return null;
  }

  private static String predict(Context context, String prompt, BooleanSupplier current) {
    try {
      File dir = context.getFilesDir().getCanonicalFile();
      File model = new File(dir, "qwen-ledger.litertlm");
      if (!model.equals(model.getCanonicalFile()) || !model.isFile() || model.canWrite() ||
          model.length() != MODEL_SIZE || !current.getAsBoolean()) return null;
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      try (FileInputStream in = new FileInputStream(model)) {
        byte[] bytes = new byte[131072];
        for (int n; (n = in.read(bytes)) != -1; ) {
          if (!current.getAsBoolean()) return null;
          digest.update(bytes, 0, n);
        }
      }
      StringBuilder sha = new StringBuilder();
      for (byte b : digest.digest()) sha.append(String.format(Locale.ROOT, "%02x", b & 255));
      if (!MODEL_SHA.contentEquals(sha) || !current.getAsBoolean()) return null;
      try (Engine engine = new Engine(new EngineConfig(model.getAbsolutePath(), new Backend.CPU(),
          null, null, 512, null, context.getCacheDir().getAbsolutePath()))) {
        engine.initialize();
        if (!current.getAsBoolean()) return null;
        try (Conversation chat = engine.createConversation(new ConversationConfig())) {
          StringBuilder out = new StringBuilder();
          for (Content part : chat.sendMessage(prompt).getContents().getContents()) {
            if (!(part instanceof Content.Text)) return null;
            String text = ((Content.Text) part).getText();
            if (out.length() + text.length() >= 2048) return null;
            out.append(text);
          }
          return current.getAsBoolean() ? out.toString() : null;
        }
      }
    } catch (Exception | LinkageError unavailable) { return null; }
  }
}
