import type { ReminderScope, ReminderAuthority } from "./reminder-authority";

export type BillRow = { issuer: string; day: string; amount: string };
export type BillSettings = ReminderScope & {
  zone: string;
  hour: number;
  minute: number;
  schedulePending?: boolean; // Older APKs cannot report OS reservation status.
};
export type BillPort = {
  preferences(user: string, device: string): Promise<BillSettings | null>;
  writeTicket(): Promise<number>;
  configure(
    s: ReminderScope,
    zone: string,
    hour: number,
    minute: number,
    epoch: number,
  ): Promise<boolean>;
  clear(s: ReminderScope): Promise<void>;
  details(s: ReminderScope, ticket: string): Promise<BillRow[] | null>;
};
type Gate = {
  port: BillPort;
  current: () => boolean;
  verify: (s: ReminderScope) => Promise<ReminderAuthority>;
};
export const billTicket = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
    value,
  );
export function parseBillTime(text: string) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(text)) return null;
  return { hour: Number(text.slice(0, 2)), minute: Number(text.slice(3)) };
}
async function allowed(g: Gate, s: ReminderScope) {
  if (!g.current()) return false;
  // The server receives only authority versions, never a ticket, time, issuer or amount.
  const scope = {
    userId: s.userId,
    deviceId: s.deviceId,
    collectorVersion: s.collectorVersion,
    consentVersion: s.consentVersion,
  };
  const verdict = await g.verify(scope);
  if (!g.current()) return false;
  if (verdict === "revoked") await g.port.clear(scope);
  return verdict === "allowed" && g.current();
}
export async function saveBillTime(
  g: Gate,
  s: ReminderScope,
  zone: string | null,
  clock: string,
) {
  const t = parseBillTime(clock);
  if (!t || !zone || !g.current()) return false;
  const epoch = await g.port.writeTicket();
  if (!(await allowed(g, s))) return false;
  const submitted = await g.port
    .configure(s, zone, t.hour, t.minute, epoch)
    .catch(() => false);
  if (!g.current()) return false;
  // The vault commits before the OS schedules. A rejected replacement must not
  // acknowledge an older time, another owner or a superseded consent version.
  const stored = await g.port.preferences(s.userId, s.deviceId);
  if (
    !g.current() ||
    !stored ||
    stored.userId !== s.userId ||
    stored.deviceId !== s.deviceId ||
    stored.collectorVersion !== s.collectorVersion ||
    stored.consentVersion !== s.consentVersion ||
    stored.zone !== zone ||
    stored.hour !== t.hour ||
    stored.minute !== t.minute
  )
    return false;
  return stored.schedulePending === true ? "pending" : submitted;
}
export async function readBillDetail(
  g: Gate,
  s: ReminderScope,
  ticket: string,
) {
  if (!billTicket(ticket) || !(await allowed(g, s))) return null;
  const rows = await g.port.details(s, ticket);
  return g.current() && rows?.length ? rows : null;
}
