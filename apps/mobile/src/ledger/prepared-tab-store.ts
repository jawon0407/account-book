/** Only for presentation data. Auth, permissions and save receipts always consult their owners. */
export const TAB_FRESH_MS = 30_000;
const PREPARE_TIMEOUT_MS = 15_000;
type Entry = { pending?: Promise<unknown>; value?: unknown; until: number };
class PreparedTabStore {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private revision = 0;
  version = () => this.revision;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  invalidate() {
    this.entries.clear();
    this.revision++;
    this.listeners.forEach(f => f());
  }
  peek<T>(key: string): T | undefined {
    const item = this.entries.get(key);
    if (!item || item.pending) return undefined;
    if (Date.now() >= item.until) { this.entries.delete(key); return undefined; }
    return item.value as T;
  }
  /** Seed a verified authoritative read without replacing a current request for the same key. */
  prime<T>(key: string, value: T) {
    if (this.entries.get(key)?.pending) return;
    this.setEntry(key, { value, until: Date.now() + TAB_FRESH_MS });
  }
  private setEntry(key: string, entry: Entry) {
    if (!this.entries.has(key) && this.entries.size >= 24) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(key, entry);
  }
  load<T>(key: string, fetch: () => Promise<T>): Promise<T> {
    const hit = this.peek<T>(key);
    if (hit !== undefined) return Promise.resolve(hit);
    const existing = this.entries.get(key)?.pending;
    if (existing) return existing as Promise<T>;
    const entry: Entry = { until: 0 };
    let timer: ReturnType<typeof setTimeout>;
    const work = new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Tab preparation timed out")), PREPARE_TIMEOUT_MS);
      fetch().then(resolve, reject);
    }).then(value => {
      if (this.entries.get(key) === entry) {
        entry.value = value;
        entry.until = Date.now() + TAB_FRESH_MS;
        delete entry.pending;
      }
      return value;
    }, cause => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
      throw cause;
    }).finally(() => clearTimeout(timer));
    entry.pending = work;
    this.setEntry(key, entry);
    return work;
  }
}
const sessions = new WeakMap<object, PreparedTabStore>();
export function preparedTabsFor(session: object) {
  let value = sessions.get(session);
  if (!value) { value = new PreparedTabStore(); sessions.set(session, value); }
  return value;
}
