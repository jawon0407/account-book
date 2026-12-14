export const interests = [
  "운동",
  "문화",
  "여행",
  "독서",
  "게임",
  "기타",
] as const;
export type Interest = (typeof interests)[number];
export function shouldOfferOptionalProfile(
  eligible: boolean | undefined,
  decided: boolean,
) {
  return eligible === true && !decided;
}
export function localDay(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export function normalizeBirthday(input: string, today: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  const match = /^(\d{4})\s*[.-]?\s*(\d{2})\s*[.-]?\s*(\d{2})\.?$/.exec(raw);
  const normalized = match ? match.slice(1).join("-") : "";
  const date = new Date(normalized + "T12:00:00Z");
  if (
    !match ||
    normalized < "0001-01-01" ||
    normalized > today ||
    !Number.isFinite(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== normalized
  )
    throw new Error("생년월일을 올바르게 입력해 주세요. 예: 2000. 02. 29.");
  return normalized;
}
