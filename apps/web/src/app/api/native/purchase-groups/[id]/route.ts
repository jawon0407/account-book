import {
  handleNativeCoreRoute,
  type CoreRouteContext,
} from "../../../../../server/core/route-adapter.js";
export {
  unsupportedCoreRoute as POST,
  unsupportedCoreRoute as PUT,
  unsupportedCoreRoute as HEAD,
  unsupportedCoreRoute as OPTIONS,
} from "../../../../../server/core/route-adapter.js";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;
export const GET = (request: Request, context: CoreRouteContext) =>
  handleNativeCoreRoute("purchasesGet", request, context);
export const PATCH = (request: Request, context: CoreRouteContext) =>
  handleNativeCoreRoute("purchasesUpdate", request, context);
export const DELETE = (request: Request, context: CoreRouteContext) =>
  handleNativeCoreRoute("purchasesUnlink", request, context);
