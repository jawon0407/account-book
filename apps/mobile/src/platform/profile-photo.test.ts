import { beforeEach, expect, it, vi } from "vitest";
import { pickProfileImageUri } from "./profile-photo";

const picker = vi.hoisted(() => vi.fn());
vi.mock("expo", () => ({ requireOptionalNativeModule: () => ({ pickProfileImageUri: picker }) }));
beforeEach(() => picker.mockReset());
it("returns only the selected Android content URI and treats cancellation as no selection", async () => {
  picker.mockResolvedValueOnce("content://test.photos/item/1").mockResolvedValueOnce(null);
  await expect(pickProfileImageUri()).resolves.toBe("content://test.photos/item/1");
  await expect(pickProfileImageUri()).resolves.toBeNull();
});
it("never forwards network or file paths from a picker response", async () => {
  picker.mockResolvedValueOnce("https://photo.invalid/file");
  await expect(pickProfileImageUri()).rejects.toThrow();
  picker.mockResolvedValueOnce("file:///private/not-picked.jpg");
  await expect(pickProfileImageUri()).rejects.toThrow();
});
