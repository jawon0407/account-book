import { describe, expect, it } from "vitest";
import { NativeEntryStartSchema, NativeEntryRedeemSchema, NativeEntryResultSchema } from "./native-entry.js";
const proof = { deviceId: "22222222-2222-4222-8222-222222222222", challenge: "A".repeat(43), state: "A".repeat(43) };
describe("native entry strict contracts", () => {
  it("keeps purpose-specific inputs and denies client-selected redirect/token fields", () => {
    const signup = { ...proof, purpose: "sign_up", email: "synthetic@example.test", password: "long-password-123", name: "가상 이름", nickname: "가상 별명" };
    expect(NativeEntryStartSchema.safeParse(signup).success).toBe(true);
    for (const extra of [{ name: undefined }, { nickname: undefined }, { name: " " }, { nickname: "x".repeat(51) }, { name: "a\nb" }])
      expect(NativeEntryStartSchema.safeParse({ ...signup, ...extra }).success).toBe(false);
    const recovery = { ...proof, purpose: "recovery", email: signup.email };
    expect(NativeEntryStartSchema.safeParse({ ...recovery, name: "  가상 이름  " }).data).toEqual({ ...recovery, name: "가상 이름" });
    expect(NativeEntryStartSchema.safeParse(recovery).success).toBe(true);
    for (const extra of [{ returnUrl: "https://attacker.example" }, { sessionToken: "A".repeat(43) }, { provider: "google" }]) expect(NativeEntryStartSchema.safeParse({ ...signup, ...extra }).success).toBe(false);
    expect(NativeEntryStartSchema.safeParse({ ...proof, purpose: "oauth", provider: "unknown", intent: "sign_in" }).success).toBe(false);
  });
  it("does not permit caller-supplied identity or recovery credentials", () => {
    const input = { flowId: proof.deviceId, deviceId: proof.deviceId, code: proof.state, verifier: "a".repeat(64) };
    expect(NativeEntryRedeemSchema.safeParse(input).success).toBe(true);
    expect(NativeEntryRedeemSchema.safeParse({ ...input, userId: proof.deviceId }).success).toBe(false);
    expect(NativeEntryResultSchema.safeParse({ status: "password_updated", sessionToken: proof.state }).success).toBe(false);
  });
});
