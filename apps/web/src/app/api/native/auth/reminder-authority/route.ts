import { handleNativeAuthRoute } from "../../../../../server/native-auth/route-adapter.js";
export { unsupportedNativeRoute as GET, unsupportedNativeRoute as PUT, unsupportedNativeRoute as PATCH, unsupportedNativeRoute as DELETE, unsupportedNativeRoute as HEAD, unsupportedNativeRoute as OPTIONS } from "../../../../../server/native-auth/route-adapter.js";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;
/** Read-only POST keeps the expected private scope out of URL/access logs. */
export const POST = (request: Request) => handleNativeAuthRoute("reminderAuthority", request);
