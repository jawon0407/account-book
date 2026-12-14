import {
  handleCoreRoute,
  unsupportedCoreRoute,
  type CoreRouteContext,
} from "../../../../server/core/route-adapter.js";
export const PATCH = (request: Request, context: CoreRouteContext) =>
  handleCoreRoute("notificationReviewsResolve", request, context);
export const POST = unsupportedCoreRoute,
  PUT = unsupportedCoreRoute,
  GET = unsupportedCoreRoute,
  DELETE = unsupportedCoreRoute;
