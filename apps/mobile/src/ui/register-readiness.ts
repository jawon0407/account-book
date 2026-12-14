import { useLayoutEffect, useRef } from "react";
import { preparedTabsFor, TAB_FRESH_MS } from "../ledger/prepared-tab-store";
import type { SessionManager } from "../auth/session-manager";

/** A mounted register owns its rows and cursors. Only reuse a verified batch on tab entry. */
export function useRegisterReveal({
  manager,
  active,
  revision,
  ready,
  failed,
  paging,
  protectedScreen,
  reload,
}: {
  manager: SessionManager;
  active: boolean;
  revision: number;
  ready: boolean;
  failed: boolean;
  paging: boolean;
  protectedScreen: boolean;
  reload(): void;
}) {
  const store = preparedTabsFor(manager.snapshot()),
    version = store.version();
  const mark = useRef({
    active,
    revision,
    store,
    version,
    since: Date.now(),
    shown: false,
    checked: false,
    failed: false,
  });
  const previous = mark.current;
  const retryingFailure = previous.revision !== revision && previous.failed;
  const entering = active && !previous.active && !protectedScreen;
  const partialEntry = entering && !ready && !paging;
  const staleEntry =
    entering &&
    (previous.store !== store ||
      previous.version !== version ||
      previous.failed ||
      Date.now() - previous.since >= TAB_FRESH_MS);
  useLayoutEffect(() => {
    const stamp = mark.current;
    stamp.active = active;
    if (staleEntry) {
      stamp.shown = false;
      reload();
      return;
    }
    if (partialEntry) stamp.shown = false;
    // A filter/page query alone does not extend the lifetime of the reference options.
    if (stamp.revision !== revision) {
      if (retryingFailure) stamp.shown = false;
      stamp.revision = revision;
      stamp.store = store;
      stamp.version = version;
      stamp.since = Date.now();
      stamp.checked = false;
      stamp.failed = false;
    }
    if (ready) {
      if (!stamp.checked) stamp.since = Date.now();
      stamp.checked = true;
      stamp.shown = true;
      stamp.failed = failed;
    }
  });
  return (
    !staleEntry &&
    !partialEntry &&
    ((previous.shown && !retryingFailure) || ready)
  );
}
