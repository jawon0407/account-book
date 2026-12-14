import { z } from "zod";
import type { NotificationAccessPort } from "./notification-access";

export type NativePort = {
  getStatus(): Promise<unknown>;
  getBillReminderDisplayStatus?(): Promise<unknown>;
  openSettings(): Promise<unknown>;
};
const Status = z
  .object({
    available: z.literal(true),
    accessGranted: z.boolean(),
    listenerConnected: z.boolean(),
  })
  .strict()
  .refine((value) => !value.listenerConnected || value.accessGranted);
/** @param native 현재 APK의 모듈. 이전 APK/Expo Go는 null이며 안전한 미지원 상태를 반환한다. */
export function createAndroidNotificationAccess(
  native: NativePort | null,
): NotificationAccessPort {
  return {
    getStatus: async (options) => {
      if (!native) return { available: false, accessGranted: false, listenerConnected: false };
      // Capture uses the original, strict listener contract; display is a settings-only read.
      const [status, display] = await Promise.all([
        native.getStatus(),
        options?.includeBillDisplay && native.getBillReminderDisplayStatus
          ? readDisplay(native.getBillReminderDisplayStatus.bind(native))
          : undefined,
      ]);
      return { ...Status.parse(status), ...(display === undefined ? {} : { billReminderDisplay: display }) };
    },
    openSettings: async () =>
      native ? (await native.openSettings()) === true : false,
  };
}

async function readDisplay(read: () => Promise<unknown>) {
  try {
    const value = await read();
    if (value === "allowed" || value === "blocked" || value === "unsupported") return value;
  } catch { /* a failed display check must not invalidate notification listener access */ }
  return "unknown" as const;
}
