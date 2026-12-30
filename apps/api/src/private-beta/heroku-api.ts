import { pathToFileURL } from "node:url";
import { Client, type ClientConfig } from "pg";
import { privateBetaPgConfig } from "@account-book/database/private-beta";
import { parseApiEnvironment } from "../environment.js";

const CEDAR_BIND_HOST = "0.0.0.0";
const CONFIG_INVALID = "PRIVATE_BETA_CONFIG_INVALID";
const DB_UNVERIFIED = "PRIVATE_BETA_DB_UNVERIFIED";
const API_START_FAILED = "PRIVATE_BETA_API_START_FAILED";
const INCOMPATIBLE_ENV = new Set([
  "DATABASE_URL", "MIGRATION_DATABASE_URL", "BFF_DATABASE_URL", "BFF_JWT_PRIVATE_KEY",
  "AUTH_TOKEN_KEY", "AUTH_TOKEN_PREVIOUS_KEYS", "AUTH_CSRF_HMAC_KEY", "SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY",
  "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR",
]);

type Marker = Readonly<{ project_ref: string; role: string; database: string }>;
type Startup = Readonly<{
  readMarker?: (databaseUrl: string) => Promise<readonly Marker[]>;
  listen?: () => Promise<void>;
}>;

/** A single, bounded read; neither this check nor the launch path applies schema changes. */
async function readBetaMarker(connection: ClientConfig): Promise<readonly Marker[]> {
  const client = new Client({
    ...connection,
    connectionTimeoutMillis: 3_000,
    statement_timeout: 4_000,
    query_timeout: 4_000,
  });
  try {
    await client.connect();
    const result = await client.query<Marker>(
      "select project_ref, current_user::text as role, current_database()::text as database " +
      "from app_private.private_beta_marker limit 2",
    );
    return result.rows;
  } finally {
    await client.end();
  }
}

/** Cedar-only startup: validate all Config Vars, check the DB identity, then open the API listener. */
export async function startHerokuBetaApi(input: NodeJS.ProcessEnv, startup: Startup = {}): Promise<void> {
  const databaseUrl = input.API_DATABASE_URL;
  const projectRef = input.PRIVATE_BETA_PROJECT_REF;
  let connection: ClientConfig;
  let assignedPort: string;
  try {
    if (
      (!startup.listen && input !== process.env) ||
      input.NODE_ENV !== "production" || !input.PORT || !databaseUrl || !projectRef ||
      (input.NODE_TLS_REJECT_UNAUTHORIZED !== undefined && input.NODE_TLS_REJECT_UNAUTHORIZED !== "1") ||
      Object.keys(input).some((name) => input[name] !== undefined &&
        (INCOMPATIBLE_ENV.has(name.toUpperCase()) || /^PG[A-Z0-9_]+$/iu.test(name)))
    ) throw new Error(CONFIG_INVALID);
    const betaConnection = privateBetaPgConfig(input, "app_api", databaseUrl);
    if (!betaConnection) throw new Error(CONFIG_INVALID);
    connection = betaConnection;
    assignedPort = input.PORT;
    parseApiEnvironment({ ...input, API_HOST: CEDAR_BIND_HOST, API_PORT: assignedPort });
  } catch {
    throw new Error(CONFIG_INVALID);
  }
  try {
    const rows = await (startup.readMarker ? startup.readMarker(databaseUrl) : readBetaMarker(connection));
    const marker = rows[0];
    if (rows.length !== 1 || marker?.project_ref !== projectRef || marker.role !== "app_api" || marker.database !== "postgres") {
      throw new Error(DB_UNVERIFIED);
    }
  } catch {
    throw new Error(DB_UNVERIFIED);
  }
  // The API module reads process.env lazily. Do not import it before the read-only preflight succeeds.
  input.API_HOST = CEDAR_BIND_HOST;
  input.API_PORT = assignedPort;
  input.API_DATABASE_URL = databaseUrl;
  try {
    const listen = startup.listen ?? (async () => { await (await import("../main.js")).bootstrap({ abortOnError: false }); });
    await listen();
  } catch {
    throw new Error(API_START_FAILED);
  }
}

const executable = process.argv[1];
if (executable !== undefined && import.meta.url === pathToFileURL(executable).href) {
  void startHerokuBetaApi(process.env).catch((error: unknown) => {
    // Never log an environment value, stack, or raw driver error.
    const reason = error instanceof Error ? error.message : "";
    console.error(reason === CONFIG_INVALID || reason === DB_UNVERIFIED ? reason : API_START_FAILED);
    process.exitCode = 1;
  });
}
