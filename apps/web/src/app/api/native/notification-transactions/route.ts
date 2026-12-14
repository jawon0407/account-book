import { handleNativeCoreRoute, type CoreRouteContext } from "../../../../server/core/route-adapter.js";
export { unsupportedCoreRoute as GET, unsupportedCoreRoute as PATCH, unsupportedCoreRoute as DELETE, unsupportedCoreRoute as PUT, unsupportedCoreRoute as HEAD, unsupportedCoreRoute as OPTIONS } from "../../../../server/core/route-adapter.js";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;
/** Android 세션의 합성 알림만 고정된 접수 API로 위임한다. */
export const POST = (request: Request, context: CoreRouteContext) => handleNativeCoreRoute("notificationsCreate", request, context);
