import { requireOptionalNativeModule } from "expo";
import { PermissionsAndroid, Platform } from "react-native";
import type {
  BillPort,
  BillRow,
  BillSettings,
} from "../reminders/bill-actions";

type Bridge = {
  billPreferences(u: string, d: string): Promise<BillSettings | null>;
  billWriteTicket(): Promise<number>;
  configureBill(
    u: string,
    d: string,
    cv: number,
    nv: number,
    z: string,
    time: number,
    epoch: number,
  ): Promise<boolean>;
  observeBillAuthority(
    u: string,
    d: string,
    c: boolean,
    v: number,
    active: boolean,
  ): Promise<void>;
  observeBillZone(u: string, d: string, z: string, v: number): Promise<void>;
  clearBill(u: string, d: string, cv: number, nv: number): Promise<void>;
  clearAllBills(): Promise<void>;
  readBillDetail(
    u: string,
    d: string,
    cv: number,
    nv: number,
    key: string,
  ): Promise<BillRow[] | null>;
};
const bridge = requireOptionalNativeModule<Partial<Bridge>>(
  "AccountBookNotificationAccess",
);
export const billPort: BillPort | null =
  bridge?.configureBill &&
  bridge.billWriteTicket &&
  bridge.billPreferences &&
  bridge.clearBill &&
  bridge.clearAllBills &&
  bridge.readBillDetail
    ? {
        preferences: (u, d) => bridge.billPreferences!(u, d),
        writeTicket: () => bridge.billWriteTicket!(),
        configure: (s, z, h, m, e) =>
          bridge.configureBill!(
            s.userId,
            s.deviceId,
            s.collectorVersion,
            s.consentVersion,
            z,
            h * 60 + m,
            e,
          ),
        clear: (s) =>
          bridge.clearBill!(
            s.userId,
            s.deviceId,
            s.collectorVersion,
            s.consentVersion,
          ),
        details: (s, k) =>
          bridge.readBillDetail!(
            s.userId,
            s.deviceId,
            s.collectorVersion,
            s.consentVersion,
            k,
          ),
      }
    : null;
export const billCleanup = {
  observe: async (
    u: string,
    d: string,
    c: boolean,
    v: number,
    active: boolean,
  ) => {
    await bridge?.observeBillAuthority?.(u, d, c, v, active);
  },
  zone: async (u: string, d: string, z: string, v: number) => {
    await bridge?.observeBillZone?.(u, d, z, v);
  },
  all: async () => {
    await bridge?.clearAllBills?.();
  },
  changed: async (
    user: string,
    device: string,
    collector: number,
    consent: number,
  ) => {
    await bridge?.clearBill?.(user, device, collector, consent);
  },
};
/** Only invoke from an explicit enable gesture, never from mount/revalidation. */
export async function requestBillDisplay() {
  if (Platform.OS !== "android") return false;
  if (Number(Platform.Version) < 33) return true;
  const p = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  return (
    (await PermissionsAndroid.check(p)) ||
    (await PermissionsAndroid.request(p)) === PermissionsAndroid.RESULTS.GRANTED
  );
}
