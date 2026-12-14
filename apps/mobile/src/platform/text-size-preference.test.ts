import { expect, it, vi } from "vitest";
import { TextPreferenceStore, fontFactor } from "./text-size-preference";
it("persists applied preferences on this device but leaves the active size alone on failed saves", async () => {
  let disk: string | null = null;
  const io = { read:async()=>disk, write:vi.fn(async(v:string)=>{disk=v;}) };
  const a = new TextPreferenceStore(io);
  expect(a.snapshot()).toBe("system");
  await a.apply("large");
  const b = new TextPreferenceStore(io); await b.restore(); expect(b.snapshot()).toBe("large");
  io.write.mockRejectedValueOnce(new Error("disk")); await expect(b.apply("extraLarge")).rejects.toThrow();
  expect(b.snapshot()).toBe("large"); expect(fontFactor("extraLarge")).toBeGreaterThan(fontFactor("large"));
  await b.apply("system"); expect(disk).toBe("system");
});
