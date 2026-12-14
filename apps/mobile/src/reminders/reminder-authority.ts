import type { ReminderScope } from "@account-book/contracts";
import type { NativeClient } from "../api/native-client";
import type { SessionPersistence } from "../auth/session-persistence";

export type { ReminderScope } from "@account-book/contracts";
export type ReminderAuthority = "allowed" | "unavailable" | "revoked";

/** Never rotates credentials, signs out or starts collection on behalf of a scheduled job. */
export async function readReminderAuthority(
  expected: Readonly<ReminderScope>, storage: Pick<SessionPersistence, "peekExisting">,
  api: Pick<NativeClient, "reminderAuthority">, current: () => boolean,
): Promise<ReminderAuthority> {
  try {
    if (!current()) return "unavailable";
    const saved = await storage.peekExisting();
    if (!current()) return "unavailable";
    if (!saved || saved.session.userId !== expected.userId || saved.session.deviceId !== expected.deviceId)
      return "revoked";
    const {allowed} = await api.reminderAuthority(saved.sessionToken, expected);
    if (!current()) return "unavailable";
    // Another JS runtime can change SecureStore without advancing this manager's local epoch.
    const latest = await storage.peekExisting();
    if (!current()) return "unavailable";
    if (!latest || latest.session.userId !== expected.userId || latest.session.deviceId !== expected.deviceId)
      return "revoked";
    if (latest.sessionToken !== saved.sessionToken) return "unavailable";
    return allowed ? "allowed" : "revoked";
  } catch { return "unavailable"; }
}
