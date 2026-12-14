// The normal router entry installs Expo's URL/AbortSignal/fetch polyfills.
// An offline headless entry needs that same runtime, not a router or an Activity.
import "expo";
import { AppRegistry, NativeModules } from "react-native";
import { getRandomBytesAsync, digestStringAsync, CryptoDigestAlgorithm } from "expo-crypto";
import { createRuntime } from "../../src/app-runtime";
import { DEVICE_KEY, SessionPersistence } from "../../src/auth/session-persistence";
import { secureStorage } from "../../src/auth/secure-storage";
import { NativeClient } from "../../src/api/native-client";
import { androidTransport } from "../../src/api/android-transport";

// Only this synthetic application can create a fixture credential. The host receives
// its SHA-256 selector, never the bearer, and binds it to its own disposable DB row.
AppRegistry.registerHeadlessTask("ReminderAuthorityProbe", () => async ({nonce, seed, diagnose, userId, deviceId}) => {
  let result = "runtime-error";
  try {
    if (seed) {
      const bytes = await getRandomBytesAsync(32);
      const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
      const origin = process.env.EXPO_PUBLIC_API_ORIGIN;
      if (origin !== "https://localhost:3419") throw new Error("fixture origin");
      await secureStorage.set(DEVICE_KEY, deviceId);
      await new SessionPersistence(secureStorage, origin, () => deviceId).save({
        sessionToken: token, session: { authenticated: true, userId, deviceId,
          refreshAt: new Date(Date.now()-172800000).toISOString() },
      });
      result = "seeded:" + await digestStringAsync(CryptoDigestAlgorithm.SHA256, token);
    } else if (diagnose) {
      const origin=process.env.EXPO_PUBLIC_API_ORIGIN;
      result="diag:storage";
      const saved=await new SessionPersistence(secureStorage,origin,()=>deviceId).peekExisting();
      if (!saved) result="diag:credential-missing";
      else {
        result="diag:transport";
        await androidTransport(origin+"/probe-health");
        result="diag:before-transport";
        const client=new NativeClient(origin, async (input,init)=>{
          result="diag:native-fetch";
          const response=await androidTransport(input,init);
          result="diag:response";
          return response;
        });
        await client.reminderAuthority(saved.sessionToken,{userId,deviceId,collectorVersion:1,consentVersion:1});
        result="diag:client-ok";
      }
    } else {
      result = await createRuntime().manager.verifyReminderAuthority({ userId, deviceId, collectorVersion: 1, consentVersion: 1 });
    }
  } catch { /* fixed stage only; never log credentials or exception text */ }
  finally { NativeModules.ReminderProbeProof.finish(nonce, result); }
});
