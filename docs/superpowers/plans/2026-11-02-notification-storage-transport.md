# Notification storage consent and synthetic transport

> Execute inline with superpowers:executing-plans; test first, then qa/cso/review.

**Goal:** Connect explicit storage consent and synthetic Android events through the authenticated BFF to NestJS, without enabling real financial upload.
**Architecture:** Native bounded events → authenticated mobile client → fixed Android BFF operations → delegated JWT → existing atomic repository. Preserve event UUID and acknowledge only an exact server receipt. Consent v1 becomes outdated, never auto-upgraded.
**Stack:** Expo/TypeScript, Next.js BFF, NestJS, PostgreSQL, Zod, Vitest.
**Spec:** User approval in this conversation and `docs/status/2026-11-02-notification-delivery.ko.md` section 5; Notion development log 407323168ba6815187d1c47ed95c9de2.

## Global constraints

- Reuse current feature worktree and existing authentication, HTTPS, strict schemas and RLS. No new package or credentials.
- No hosted migration, deployment, push, real financial upload or device permission change in this unit.
- Synthetic source remains `com.android.shell`, not a bank impersonation. Server default disabled; explicit development mode AND one configured test user required. Production environment always disabled.
- No notification raw text, account hint or arbitrary identity in HTTP. No disk queue, automatic POST retry or guessed transaction year/time zone.
- Upload at most one event per verification cycle; one in-flight upload. Failed POST may perform one GET only for uncertain outcomes. Failure/unknown result stops and tells the user to inspect the ledger before manual entry.
- Stop/logout/scope change prevents subsequent sends and local acknowledgements. Already accepted requests may finish server commit; stopping is not a rollback. DB authority locks enforce withdrawal ordering.
- UI truthfully distinguishes preview, synthetic test storage and unsupported background/real upload.

## Task 1: Storage consent and server development boundary

**Files:** contracts notification-consent/notification-ingestion and tests; mobile local consent version; new Supabase migration replacing only versioned functions and receipt source constraint; database receipt model; API notification repository plus new configuration factory/tests; CoreModule; DB consent fixtures and upgrade/ingestion tests. Existing v1 fixtures referring to current behavior update to v2, historical migrations stay unchanged.
**Interfaces:** `notification-storage-v2`; existing consent generation and withdraw contract unchanged; ingestion source supports KB contract plus shell but runtime factory accepts shell only for configured test user. No privilege expansion.

1. Write failing contract/reconsent/source-policy tests, run targeted Vitest. Expected: new notice/source rejected and policy absent.
2. Implement current notice, dedicated development factory and migration. Verify old accepted consent becomes outdated, cannot write, old accept rejected; current explicit accept enables and withdrawal blocks.
3. Run contracts/API/mobile relevant suites and real disposable DB tests. Expected: all green, no owner/raw input accepted.

## Task 2: Authenticated mobile and BFF transport

**Files:** new `apps/mobile/src/api/native-notification-client.ts` and tests; native-client/session-manager; web core operations/core-controller; new native notification-transactions POST and [id] GET routes; BFF integration tests.
**Interfaces:** `createNotification(input)` and `notificationReceipt(eventId)` through SessionManager; BFF closed operations `notificationsCreate`/`notificationsGet`; exact response eventId binding for both POST and GET; existing notification scopes and Android-only channel.

1. Tests first: minimal request, strict response identity, no cookie/redirect/retry; BFF identity/path/body/scope/channel errors. Expected: missing client/operations fail.
2. Implement fixed routes, response matching and session wrappers. HTTP timeouts and credential rotation reuse existing boundaries.
3. Exercise real mobile client → CoreController → real NestJS HTTP injection with isolated repository/DB fixture where feasible, including dropped POST response + GET receipt. Expected: exactly one ledger entry, correct owner, no duplicate retry.

## Task 3: Bounded uploader, UI and final verification

**Files:** new collector notification-uploader/tests; collection-runtime/tests; mobile app composition, session fixtures; notification-access-panel/guide and collection-runtime-panel; status document.
**Interfaces:** uploader consumes existing NotificationDelivery and current generation guard; inputs receive latest consent/collector versions from verified runtime. No independent authorization polling. Max one POST/one fallback GET per 3-second cycle, first uncertain failure stops run; no post-stop automatic restart.

1. Write failing tests for no ack before receipt, response loss, mismatch, 4xx, 5xx/timeout, stopped/scope changed before send and after response, single-flight and source/time minimization. Expected: missing behavior fails.
2. Implement uploader and runtime opt-in consumer. UI popup explains synthetic-only server storage, fields, withdrawal and in-flight limits; preserve KB preview-only mode.
3. Run complete tests/typecheck/lint, real PostgreSQL regressions, Android compile if native changed, browser API smoke if local server feasible. No claim of USB test without device execution.
4. Local baseline commit after verification, independent review, qa evidence and CSO (Windows limitations explicitly reported). Record actual results and unresolved gaps in status MD and Notion. No push in this request.

## Review focus

Old consent must not authorize writes; production/other users/real source must not activate development storage; matching receipt ID must be enforced independently at BFF and mobile; session rotation/stop races must not cross account boundaries; optional transaction time absent must remain review-needed; request loss must never become false success or a second POST; authorization polling must continue while one upload is pending; migration must preserve privileges and existing evidence, not rewrite historical consent.
