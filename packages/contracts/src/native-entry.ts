import { z } from "zod";
import { AuthProviderSchema, OAuthAvailabilitySchema, PasswordResetRequestInputSchema, PasswordUpdateInputSchema, RegistrationNameSchema, SignUpInputSchema } from "./auth.js";
import { NativeAuthResponseSchema, NativeDeviceIdSchema, NativeSessionTokenSchema } from "./native-auth.js";

/** Development application identity. Production app-link registration is a separate release gate. */
export const NATIVE_AUTH_RETURN_URI = "account-book-dev://auth-return";
export const NativeEntryAvailabilitySchema = OAuthAvailabilitySchema.extend({ available: z.boolean() }).strict();
export const NativeEntryProofSchema = z.object({
  deviceId: NativeDeviceIdSchema,
  challenge: NativeSessionTokenSchema,
  state: NativeSessionTokenSchema,
}).strict();
/** Normalize display and matching identically; never silently collapse internal whitespace or fold case. */
export const NativeRegistrationNameSchema = RegistrationNameSchema;
export const NativeRegistrationNicknameSchema = NativeRegistrationNameSchema;
export const NativeEntryStartSchema = z.discriminatedUnion("purpose", [
  NativeEntryProofSchema.extend({ purpose: z.literal("sign_up"), ...SignUpInputSchema.shape,
    name: NativeRegistrationNameSchema, nickname: NativeRegistrationNicknameSchema }).strict(),
  NativeEntryProofSchema.extend({ purpose: z.literal("recovery"), ...PasswordResetRequestInputSchema.shape }).strict(),
  NativeEntryProofSchema.extend({ purpose: z.literal("oauth"), provider: AuthProviderSchema, intent: z.enum(["sign_in", "sign_up"]) }).strict(),
]);
export const NativeEntryStartedSchema = z.object({
  flowId: z.uuid(), expiresAt: z.iso.datetime(), browserUrl: z.url().nullable(),
}).strict();
export const NativeEntryRedeemSchema = z.object({
  flowId: z.uuid(), code: NativeSessionTokenSchema, deviceId: NativeDeviceIdSchema,
  verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/u),
  password: PasswordUpdateInputSchema.shape.password.optional(),
}).strict();
export const NativeEntryResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("sign_in_required") }).strict(),
  z.object({ status: z.literal("password_updated") }).strict(),
  z.object({ status: z.literal("authenticated"), credential: NativeAuthResponseSchema }).strict(),
]);
export type NativeEntryStart = z.infer<typeof NativeEntryStartSchema>;
export type NativeEntryStarted = z.infer<typeof NativeEntryStartedSchema>;
export type NativeEntryRedeem = z.infer<typeof NativeEntryRedeemSchema>;
export type NativeEntryResult = z.infer<typeof NativeEntryResultSchema>;
