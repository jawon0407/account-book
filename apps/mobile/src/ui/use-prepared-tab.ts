import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { preparedTabsFor } from "../ledger/prepared-tab-store";

type State<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "error"; cause: unknown };
export function usePreparedTab<T>(snapshot: object, key: string, loader: () => Promise<T>) {
  const store = preparedTabsFor(snapshot);
  const revision = useSyncExternalStore(store.subscribe, store.version);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  // Capture freshness on entry, not on incidental rerenders of a visible page.
  const entry = useMemo(() => ({ hit: store.peek<T>(key) }), [store, key, revision, attempt]);
  const [settled, setSettled] = useState<{ entry: typeof entry; state: State<T> }>();
  useEffect(() => {
    if (entry.hit !== undefined) return;
    let active = true;
    store.load(key, loader).then(value => {
      if (active && store.version() === revision) setSettled({ entry, state: { status: "ready", value } });
    }, cause => {
      if (active && store.version() === revision) setSettled({ entry, state: { status: "error", cause } });
    });
    return () => { active = false; };
  }, [entry, store, key, loader, revision]);
  const state: State<T> = entry.hit !== undefined ? { status: "ready", value: entry.hit }
    : settled?.entry === entry ? settled.state : { status: "loading" };
  return { state, retry };
}
