import { handleNativeCoreRoute, type CoreRouteContext } from "../../../../../server/core/route-adapter.js";
export { unsupportedCoreRoute as POST, unsupportedCoreRoute as PATCH, unsupportedCoreRoute as DELETE, unsupportedCoreRoute as PUT, unsupportedCoreRoute as HEAD, unsupportedCoreRoute as OPTIONS } from "../../../../../server/core/route-adapter.js";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;
/** 새로 저장하지 않고 본인의 동일 알림 ID 접수 결과만 확인한다. */
export const GET = (request: Request, context: CoreRouteContext) => handleNativeCoreRoute("notificationsGet", request, context);
