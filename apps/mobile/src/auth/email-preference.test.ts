import { describe, expect, it } from "vitest";
import { RememberedEmail } from "./email-preference";

describe("opt-in login email", () => {
  function fixture() {
    const data = new Map<string, string>();
    const preference = new RememberedEmail({
      get: async (key) => data.get(key) ?? null,
      set: async (key, value) => {
        data.set(key, value);
      },
      remove: async (key) => {
        data.delete(key);
      },
    });
    return { data, preference };
  }
  it("does not save until an opted-in password login succeeds", async () => {
    const { data, preference } = fixture();
    expect(await preference.read()).toBeNull();
    await preference.success("off@example.test", null);
    expect(data.size).toBe(0);
    const ticket = preference.enable();
    expect(data.size).toBe(0);
    await preference.success(" member@example.test ", ticket);
    expect([...data.values()]).toEqual(["member@example.test"]);
  });
  it("revocation deletes the previous address and invalidates a late login callback", async () => {
    const { data, preference } = fixture();
    const ticket = preference.enable();
    await preference.success("old@example.test", ticket);
    const revocation = preference.disable();
    await preference.success("late@example.test", ticket);
    await revocation;
    expect(data.size).toBe(0);
    expect(await preference.read()).toBeNull();
  });
});
