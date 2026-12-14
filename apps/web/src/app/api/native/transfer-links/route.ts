import {
  handleNativeCoreRoute,
  type CoreRouteContext,
} from "../../../../server/core/route-adapter.js";
export {
  unsupportedCoreRoute as PATCH,
  unsupportedCoreRoute as DELETE,
  unsupportedCoreRoute as PUT,
  unsupportedCoreRoute as HEAD,
  unsupportedCoreRoute as OPTIONS,
} from "../../../../server/core/route-adapter.js";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;
export const GET = (request: Request, context: CoreRouteContext) =>
  handleNativeCoreRoute("transfersList", request, context);
export const POST = (request: Request, context: CoreRouteContext) =>
  handleNativeCoreRoute("transfersLink", request, context);
