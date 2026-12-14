# Android 단일 은행 검수판 Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans or superpowers:subagent-driven-development. Steps use checkbox syntax for tracking.

**Goal:** Use one isolated Android APK for separate, source-specific KakaoBank and Toss cash-notification trials without a PC UI.

**Architecture:** Reuse the existing local-only pilot artifact, HTTPS/consent/session gates and disposable ledger. The operator arms one exact source per trial; the user selects the same source in the app. Bind the ID to the native session before reading content. Store only the existing minimal transaction fields.

**Tech Stack:** Kotlin, Expo, NestJS, mobile BFF, PostgreSQL.

**Spec:** [Existing restricted trial](../specs/2026-11-25-kb-first-live-pilot-design.md) with the 12/11 Notion mobile-first decision and this narrower Android-tested-sources extension.

## Global constraints

Local debug/isolated ledger only, one source and at most one transaction per fresh trial (up to 10 minutes). No PC UI, real customer storage, arbitrary packages, SMS/KakaoTalk, raw alert persistence, OAuth or deployment changes. No real-device permission changes by automation. Leave existing normal and synthetic build modes disabled for live ingress.

## Review focus

Test app-selected source vs. server-configured source, wrong app before content lambda, parser mismatch and an old empty start request, missing/changed response source, and retry/stop/expiry and account boundaries. Readiness is independent of coding but both must pass before the physical trial.

## Tasks

- [ ] Host: reproduce isolated preflight, identify Linux engine state, restore the installed engine without broad changes if possible, run only disposable local rehearsal first.
- [ ] Server: add strict shared pilot source and begin/eligibility result schemas. Verify rejecting user-source mismatch before consuming the window, accepting the exact source + parser only and retaining old isolation safeguards.
- [ ] Mobile: use live-only explicit source choices; pass source through the bridge. Bind native start to the requested / server-armed source, and prove nonchosen content is never evaluated, including transport revalidation. Build a single ARM64 local pilot APK.
- [ ] Integration: run API/BFF/mobile/native regression; independently check artifact identity, label, manifest, native bundle and pinned origin. Keep synthetic and production builds separate.
- [ ] Mobile physical test: after tester authorizes, issue separate trials for each approved source and verify actual receipt and mobile +1, closure +0, and cleanup. Do not create artificial real transactions; no arriving event means not yet verified.

## Approved continuation: KakaoBank operator only (2026-12-11)

Keep the installed APK and the readiness-only mode unchanged. Extend the disposable loopback runner with a separate KakaoBank operator mode; do not reuse the old KB/PC operator or remove the readiness mode's deny rules. The user will enable notification access only after the synthetic verification is reported.

- [x] API transaction boundary: once the first receipt is inserted, update its own locked, running and unexpired pilot row to closed before commit. Treat expiry or a missing update as a rollback. Receipt GET for the enrolled session can recover a lost response; no repeat POST can write. Compared the new repository regression before and after the change.
- [x] Local operator: preserve loopback certificates and disposable database controls; start with unarmed API. Allow only the Android enrollment/ledger/pilot routes required by this APK. Create a single KakaoBank-only ready row for the currently active, consented Android session with the default ten-minute ceiling. Manual start stays on the device and the operator ends on timeout, stop or failure.
- [x] Host-only rehearsal: exercised the same routes and real disposable DB with generated fixtures only. Two concurrent valid requests left exactly one stored receipt and one ledger record; verified closed, both repeat and fresh POST fail, only receipt GET can recover. Verified timeout with no record, rejection after expiry/manual stop, and cleanup of only owned resources. No device connection.
- [ ] Report separately: same APK, OS access not changed, verified synthetic outcomes and cleanup; then user decides when to enter the live device stage. KakaoBank is first; Toss stays closed.
