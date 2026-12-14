import { beforeEach, expect, it, vi } from "vitest";
vi.mock("../platform/profile-photo", () => ({pickProfileImageUri: async () => null}));
import {
  dismissOptionalProfile,
  hasProfileDecision,
  readDeviceProfile,
  saveDeviceProfile,
  type SelectedPhoto,
} from "./device-profile";

const device = vi.hoisted(() => ({
  values: new Map<string, string>(),
  files: new Set<string>(),
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => device.values.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => {
    device.values.set(k, v);
  },
}));
vi.mock("expo-crypto", () => ({
  randomUUID: () => "11111111-1111-4111-8111-111111111111",
}));
vi.mock("react-native", () => ({ Image: {} }));
vi.mock("expo-file-system", () => ({
  Paths: { document: "file:///private" },
  Directory: class {
    uri: string;
    constructor(root: string, name: string) {
      this.uri = root + "/" + name;
    }
    create() {}
  },
  File: class {
    uri: string;
    constructor(dir: { uri: string }, name: string) {
      this.uri = dir.uri + "/" + name;
    }
    get exists() {
      return device.files.has(this.uri);
    }
    delete() {
      device.files.delete(this.uri);
    }
  },
}));
const owner = "22222222-2222-4222-8222-222222222222",
  other = "33333333-3333-4333-8333-333333333333";
beforeEach(() => {
  device.values.clear();
  device.files.clear();
});
it("skip writes no optional data; the dismissal only applies to its owner", async () => {
  await dismissOptionalProfile(owner);
  expect(await hasProfileDecision(owner)).toBe(true);
  expect(await hasProfileDecision(other)).toBe(false);
  expect(await readDeviceProfile(owner)).toBeNull();
  expect([...device.values.values()]).toEqual(["1"]);
});
it("does not publish a profile pointing at an unfinished copy and removes only the app's image", async () => {
  let start!: () => void, finish!: () => void;
  const started = new Promise<void>((r) => {
      start = r;
    }),
    wait = new Promise<void>((r) => {
      finish = r;
    });
  const original = {
    copy: async (to: { uri: string }) => {
      start();
      await wait;
      device.files.add(to.uri);
    },
    delete: vi.fn(),
  };
  const work = saveDeviceProfile(
    owner,
    "2000-02-29",
    ["문화"],
    { file: original, extension: "png" } as unknown as SelectedPhoto,
    () => true,
  );
  await started;
  await Promise.resolve();
  await Promise.resolve();
  expect(await readDeviceProfile(owner)).toBeNull();
  finish();
  await work;
  expect((await readDeviceProfile(owner))?.photoUri).toMatch(
    /^file:\/\/\/private\//,
  );
  expect(await readDeviceProfile(other)).toBeNull();
  await saveDeviceProfile(owner, null, [], null, () => true);
  expect(device.files.size).toBe(0);
  expect(original.delete).not.toHaveBeenCalled();
});
it("removes a staged copy rather than writing optional data if ownership changes during the copy", async () => {
  let ready = true;
  const photo = {
    file: {
      copy: async (to: { uri: string }) => {
        device.files.add(to.uri);
        ready = false;
      },
    },
    extension: "png",
  } as unknown as SelectedPhoto;
  await expect(
    saveDeviceProfile(owner, "2000-02-29", [], photo, () => ready),
  ).rejects.toThrow();
  expect(device.files.size).toBe(0);
  expect(await readDeviceProfile(owner)).toBeNull();
});
