import { z } from "zod";
import { utf16Length } from "./string-length.js";
import { ExpectedVersionSchema, LedgerIdSchema, TimestampSchema, VersionSchema } from "./ledger-common.js";
import { LedgerTimeZoneSchema } from "./ledger-time.js";
import { CurrentUserSchema } from "./auth.js";
import { zonesForCountry } from "./residence-catalog.js";

const CountryCodeSchema = z.string().regex(/^[A-Z]{2}$/u);

/** 구형 Android와 PC의 고정 쓰기 계약. 새 필드는 v2에만 노출한다. */
export const LegacyUpdateProfileInputSchema = z.object({
  nickname: z.string().trim().check(utf16Length(1, 50)).nullable().optional(),
  ledgerTimeZone: LedgerTimeZoneSchema.optional(),
  expectedVersion: ExpectedVersionSchema,
}).strict()
  .refine(value => value.nickname !== undefined || value.ledgerTimeZone !== undefined, { message: "PROFILE_UPDATE_EMPTY" });

/** 위임 API가 받는 두 버전의 공통 저장 계약. 사용자나 읽기 전용 값은 외부에서 지정할 수 없다. */
export const UpdateProfileInputSchema = LegacyUpdateProfileInputSchema
  .safeExtend({ residenceCountry: CountryCodeSchema.optional() })
  .refine(value => value.residenceCountry === undefined || (
    value.ledgerTimeZone !== undefined && zonesForCountry(value.residenceCountry).includes(value.ledgerTimeZone)
  ), { message: "PROFILE_RESIDENCE_ZONE_MISMATCH", path: ["ledgerTimeZone"] });
export type UpdateProfileInput = z.infer<typeof UpdateProfileInputSchema>;

/** 새 앱의 거주 변경에는 국가가 필요하지만 닉네임만 보내는 요청은 그대로 유효하다. */
export const UpdateProfileV2InputSchema = UpdateProfileInputSchema.refine(
  value => value.ledgerTimeZone === undefined || value.residenceCountry !== undefined,
  { message: "PROFILE_RESIDENCE_COUNTRY_REQUIRED", path: ["residenceCountry"] },
);

/** 이미 설치된 앱과 웹의 고정 응답. 새 필드는 여기 추가하지 않는다. */
export const LegacyProfileSchema = z.object({
  id: LedgerIdSchema,
  nickname: z.string().check(utf16Length(1, 50)).nullable(),
  avatarObjectKey: z.string().check(utf16Length(38, 512)).nullable(),
  signupProvider: z.enum(["email", "google", "kakao", "naver", "unknown"]),
  role: z.enum(["member", "admin"]),
  // 구버전 응답은 생략 가능. 새 API는 미설정 null 또는 현재 거주 시간대를 반환한다.
  ledgerTimeZone: LedgerTimeZoneSchema.nullable().optional(),
  version: VersionSchema,
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
}).strict();

/** v2 본인 프로필. 확인된 현재 이메일만 반환하며 비밀번호·토큰·등록 이름은 포함하지 않는다. */
export const ProfileSchema = LegacyProfileSchema.extend({
  verifiedEmail: CurrentUserSchema.shape.email.optional(),
  residenceCountry: CountryCodeSchema.nullable().optional(),
  residenceRequired: z.boolean().optional(),
  nativeSignupProfileEligible: z.boolean().optional(),
});
export type Profile = z.infer<typeof ProfileSchema>;
