import {
  handleNativeCoreRoute,
  unsupportedCoreRoute,
} from "../../../../server/core/route-adapter.js";
export const GET = (request: Request) =>
  handleNativeCoreRoute("notificationReviewsList", request);
export const POST = unsupportedCoreRoute,
  PUT = unsupportedCoreRoute,
  PATCH = unsupportedCoreRoute,
  DELETE = unsupportedCoreRoute;
