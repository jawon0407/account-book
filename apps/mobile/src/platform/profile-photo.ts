import { requireOptionalNativeModule } from "expo";

/** Only the picker Activity's transient, read-only selection may enter the profile flow. */
export async function pickProfileImageUri(): Promise<string | null> {
  const port = requireOptionalNativeModule<{ pickProfileImageUri?: () => Promise<string | null> }>("AccountBookNotificationAccess");
  if (!port?.pickProfileImageUri) throw new Error("이 기기에서 사진 선택을 열 수 없어요.");
  const selected = await port.pickProfileImageUri();
  if (selected === null) return null;
  if (typeof selected !== "string" || !/^content:\/\/[^/\s]+\//i.test(selected))
    throw new Error("선택한 이미지를 읽을 수 없어요.");
  return selected;
}
