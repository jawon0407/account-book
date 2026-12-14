import {
  handleCoreRoute,
  unsupportedCoreRoute,
} from "../../../server/core/route-adapter.js";
export const GET = (request: Request) =>
  handleCoreRoute("notificationReviewsList", request);
export const POST = unsupportedCoreRoute,
  PUT = unsupportedCoreRoute,
  PATCH = unsupportedCoreRoute,
  DELETE = unsupportedCoreRoute;
