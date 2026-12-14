import { Directory, File, FileMode, Paths } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import { Image } from "react-native";
import { z } from "zod";
import { secureStorage } from "../auth/secure-storage";
import { pickProfileImageUri } from "../platform/profile-photo";
import { interests, type Interest } from "./optional-profile";

const stored = z
  .object({
    birthday: z.string().nullable(),
    interests: z.array(z.enum(interests)).max(3),
    photo: z
      .string()
      .regex(/^[a-f0-9-]{36}\.(?:jpg|png|webp)$/)
      .nullable(),
  })
  .strict();
function ownerKey(owner: string) {
  return "account-book.optional-profile.v1." + z.uuid().parse(owner);
}
function folder(owner: string) {
  return new Directory(Paths.document, ownerKey(owner));
}
export async function hasProfileDecision(owner: string) {
  const key = ownerKey(owner);
  return (
    (await secureStorage.get(key + ".dismissed")) === "1" ||
    (await secureStorage.get(key)) !== null
  );
}
/** Store no personal fields on Skip. Failing to remember dismissal must not block the ledger. */
export function dismissOptionalProfile(owner: string) {
  return secureStorage.set(ownerKey(owner) + ".dismissed", "1");
}
export async function readDeviceProfile(owner: string) {
  const value = await secureStorage.get(ownerKey(owner));
  if (!value) return null;
  const {
    birthday,
    interests: selected,
    photo,
  } = stored.parse(JSON.parse(value));
  const image = photo ? new File(folder(owner), photo) : null;
  return {
    birthday,
    interests: selected,
    photoUri: image?.exists ? image.uri : null,
  };
}
export type SelectedPhoto = { file: File; extension: "jpg" | "png" | "webp" };
export async function pickProfilePhoto(): Promise<SelectedPhoto | null> {
  const uri = await pickProfileImageUri();
  if (!uri) return null;
  if (!uri.startsWith("content://")) throw new Error("선택한 사진을 열 수 없어요.");
  const file = new File(uri);
  if (
    !/^(file|content):\/\//i.test(file.uri) ||
    file.size < 12 ||
    file.size > 8 * 1024 * 1024
  )
    throw new Error("8MB 이하의 JPG, PNG 또는 WebP 사진을 선택해 주세요.");
  const handle = file.open(FileMode.ReadOnly);
  let prefix: Uint8Array;
  try {
    prefix = handle.readBytes(12);
  } finally {
    handle.close();
  }
  const extension =
    prefix[0] === 0xff && prefix[1] === 0xd8 && prefix[2] === 0xff
      ? "jpg"
      : prefix[0] === 0x89 &&
          String.fromCharCode(...prefix.slice(1, 4)) === "PNG"
        ? "png"
        : String.fromCharCode(...prefix.slice(0, 4)) === "RIFF" &&
            String.fromCharCode(...prefix.slice(8, 12)) === "WEBP"
          ? "webp"
          : null;
  if (!extension) throw new Error("지원하지 않는 사진 형식이에요.");
  const { width, height } = await Image.getSize(file.uri);
  if (width <= 0 || height <= 0 || width * height > 48000000)
    throw new Error("사진 크기를 줄인 후 다시 선택해 주세요.");
  return { file, extension };
}
/** A null photo removes the app's copy; undefined preserves the existing one. Never delete the selected original. */
export async function saveDeviceProfile(
  owner: string,
  birthday: string | null,
  selected: readonly Interest[],
  photo: SelectedPhoto | null | undefined,
  isOwnerReady: () => boolean,
) {
  const key = ownerKey(owner),
    dir = folder(owner);
  const raw = await secureStorage.get(key);
  const before = raw ? stored.parse(JSON.parse(raw)).photo : null;
  let name = photo === undefined ? before : null;
  let copy: File | null = null;
  try {
    if (!isOwnerReady()) throw new Error("로그인 상태를 다시 확인해 주세요.");
    if (photo) {
      dir.create({ idempotent: true, intermediates: true });
      name = randomUUID() + "." + photo.extension;
      copy = new File(dir, name);
      await photo.file.copy(copy);
    }
    if (!isOwnerReady()) throw new Error("로그인 상태를 다시 확인해 주세요.");
    await secureStorage.set(
      key,
      JSON.stringify(
        stored.parse({ birthday, interests: selected, photo: name }),
      ),
    );
  } catch (error) {
    if (copy?.exists) copy.delete();
    throw error;
  }
  if (before && name !== before) {
    const obsolete = new File(dir, before);
    if (obsolete.exists) obsolete.delete();
  }
}
