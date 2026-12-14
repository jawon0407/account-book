import { z } from "zod";
import { NATIVE_AUTH_RETURN_URI, NativeSessionTokenSchema } from "@account-book/contracts";
import { ClientError } from "../api/client-error";
const Return = z.object({ flowId: z.uuid(), state: NativeSessionTokenSchema, code: NativeSessionTokenSchema.optional(), error: z.literal("cancelled").optional() }).strict()
  .refine(value => (value.code !== undefined) !== (value.error !== undefined));
/** Only the exact application callback with one unambiguous code or cancellation is accepted. */
export function parseAuthReturn(value: string) {
  try {
    if (value.length > 2048) throw new Error();
    const url = new URL(value);
    if (`${url.protocol}//${url.host}${url.pathname}` !== NATIVE_AUTH_RETURN_URI || url.username || url.password || url.hash ||
      [...url.searchParams.keys()].some(key => url.searchParams.getAll(key).length !== 1)) throw new Error();
    return Return.parse(Object.fromEntries(url.searchParams));
  } catch { throw new ClientError("AUTH_OAUTH_TRANSACTION_INVALID"); }
}
