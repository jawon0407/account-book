import { handleNativeEntry } from "../../../../../../server/native-auth/native-entry-route.js";
export { unsupportedNativeRoute as POST, unsupportedNativeRoute as PUT, unsupportedNativeRoute as PATCH, unsupportedNativeRoute as DELETE, unsupportedNativeRoute as HEAD, unsupportedNativeRoute as OPTIONS } from "../../../../../../server/native-auth/route-adapter.js";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;
/** Fixed entry operation; application and browser authority stay in separate boundaries. */
export const GET = (request: Request) => handleNativeEntry("availability", request);
