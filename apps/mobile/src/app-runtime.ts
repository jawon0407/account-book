import { randomUUID, digestStringAsync, CryptoDigestAlgorithm, CryptoEncoding } from "expo-crypto";
import { Linking } from "react-native";
import { NativeClient } from "./api/native-client";
import { SessionManager } from "./auth/session-manager";
import { secureStorage } from "./auth/secure-storage";
import { androidTransport } from "./api/android-transport";
import { EntryFlow } from "./auth/entry-flow";
import { billCleanup } from "./platform/bill-reminders";

type Runtime = { manager: SessionManager; entry: EntryFlow };
let runtime: Runtime | undefined;

/** 화면과 예약 작업은 같은 JS 런타임에서 동의·로그아웃의 진행 상태까지 공유한다. */
export function createRuntime(): Runtime {
  if (runtime) return runtime;
  const client = new NativeClient(
      process.env.EXPO_PUBLIC_API_ORIGIN ?? "",
      androidTransport,
  );
  const manager = new SessionManager(client, secureStorage, randomUUID, billCleanup);
  const entry = new EntryFlow({ api: client.entry, origin: client.origin, storage: secureStorage, manager,
    createVerifier: () => `${randomUUID()}${randomUUID()}`.replace(/-/gu, ""),
    challenge: async value => (await digestStringAsync(CryptoDigestAlgorithm.SHA256, value, { encoding: CryptoEncoding.BASE64 })).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, ""),
    openBrowser: url => Linking.openURL(url), now: () => Date.now() });
  return runtime = { manager, entry };
}
