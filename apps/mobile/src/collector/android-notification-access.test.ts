import { describe, expect, it } from "vitest";
import { createAndroidNotificationAccess } from "./android-notification-access";

describe("Android permission bridge", () => {
  it.each([
    [true, "blocked", "blocked"], [false, "allowed", "allowed"],
    [true, "unsupported", "unsupported"], [true, "unexpected", "unknown"],
  ])("reads bill display separately from listener access (%s, %s)", async (granted,status,expected) => {
    const port = createAndroidNotificationAccess({
      getStatus: async () => ({available:true,accessGranted:granted,listenerConnected:false}),
      getBillReminderDisplayStatus: async () => status,
      openSettings: async () => { throw new Error("must not request permission"); },
    });
    expect(await port.getStatus({includeBillDisplay:true})).toMatchObject({accessGranted:granted,billReminderDisplay:expected});
  });
  it("does not lose listener state when the optional display check fails", async () => {
    const port=createAndroidNotificationAccess({
      getStatus:async()=>({available:true,accessGranted:true,listenerConnected:true}),
      getBillReminderDisplayStatus:async()=>{throw new Error("unavailable");},openSettings:async()=>false,
    });
    expect(await port.getStatus({includeBillDisplay:true})).toMatchObject({accessGranted:true,billReminderDisplay:"unknown"});
  });
  it("does not query bill display on the capture path", async () => {
    let calls=0;
    const port=createAndroidNotificationAccess({
      getStatus:async()=>({available:true,accessGranted:true,listenerConnected:true}),
      getBillReminderDisplayStatus:async()=>{calls++;return "allowed";},openSettings:async()=>false,
    });
    expect(await port.getStatus()).not.toHaveProperty("billReminderDisplay");expect(calls).toBe(0);
  });
  it("supports an older APK without crashing or inventing permission", async () => {
    const androidNotificationAccess = createAndroidNotificationAccess(null);
    expect(await androidNotificationAccess.getStatus()).toEqual({
      available: false,
      accessGranted: false,
      listenerConnected: false,
    });
    expect(await androidNotificationAccess.openSettings()).toBe(false);
  });
  it("returns verified OS booleans and delegates only explicit settings navigation", async () => {
    let opens = 0;
    const port = createAndroidNotificationAccess({
      getStatus: async () => ({
        available: true,
        accessGranted: true,
        listenerConnected: false,
      }),
      openSettings: async () => {
        opens++;
        return true;
      },
    });
    expect(await port.getStatus()).toEqual({
      available: true,
      accessGranted: true,
      listenerConnected: false,
    });
    expect(opens).toBe(0);
    expect(await port.openSettings()).toBe(true);
    expect(opens).toBe(1);
  });
  it.each([
    {},
    { available: true, accessGranted: "true", listenerConnected: false },
    { available: true, accessGranted: false, listenerConnected: true },
  ])("rejects invalid OS status %j", async (value) => {
    const port = createAndroidNotificationAccess({
      getStatus: async () => value,
      openSettings: async () => false,
    });
    await expect(port.getStatus()).rejects.toThrow();
  });
  it("does not treat a non-boolean settings response as success", async () => {
    const port = createAndroidNotificationAccess({
      getStatus: async () => null,
      openSettings: async () => "true",
    });
    expect(await port.openSettings()).toBe(false);
  });
});
