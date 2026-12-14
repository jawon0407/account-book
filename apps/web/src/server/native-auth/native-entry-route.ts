import "server-only";
import { createRequestContainer } from "../container.js";
import { coreFailure } from "../core/http-boundary.js";
import type { EntryOperation } from "./native-entry-controller.js";

/** Request-owned composition; configuration failures never expose environment values. */
export async function handleNativeEntry(operation: EntryOperation, request: Request): Promise<Response> {
  try { return await createRequestContainer().nativeEntryController.handle(operation, request); }
  catch { return coreFailure("AUTH_PROVIDER_UNAVAILABLE", 503); }
}
