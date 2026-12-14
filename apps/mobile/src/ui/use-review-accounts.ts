import { useEffect, useState } from "react";
import type { Account } from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
export function useReviewAccounts(manager: SessionManager) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  useEffect(() => {
    let alive = true;
    void manager
      .accounts(true)
      .then((r) => {
        if (alive) setAccounts(r.items);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [manager]);
  return accounts;
}
