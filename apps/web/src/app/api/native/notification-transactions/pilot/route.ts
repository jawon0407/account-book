import {handleNativeCoreRoute, type CoreRouteContext} from "../../../../../server/core/route-adapter.js";
export {unsupportedCoreRoute as PATCH,unsupportedCoreRoute as PUT,unsupportedCoreRoute as HEAD,unsupportedCoreRoute as OPTIONS} from "../../../../../server/core/route-adapter.js";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=10;
/** Authenticated Android preflight. No transaction data is sent to this route. */
export const GET=(request:Request,context:CoreRouteContext)=>handleNativeCoreRoute("pilotEligibility",request,context);
export const POST=(request:Request,context:CoreRouteContext)=>handleNativeCoreRoute("pilotStart",request,context);
export const DELETE=(request:Request,context:CoreRouteContext)=>handleNativeCoreRoute("pilotStop",request,context);
