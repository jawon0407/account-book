import type { ClientConfig } from "pg";
import { SUPABASE_OFFICIAL_CA } from "./supabase-official-ca.js";

const PROJECT_REF = /^[a-z]{20}$/u;
const OFFICIAL_POOLER = /^aws-[0-9]+-[a-z]{2}(?:-[a-z]+){1,2}-[0-9]+\.pooler\.supabase\.com$/u;
const TRUST_OVERRIDES = /^(?:PG[A-Z0-9_]+|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR)$/iu;
const CONFIG_INVALID = "PRIVATE_BETA_DB_CONFIG_INVALID";

function serializesBffPasswordOnly(input: string, url: URL): boolean {
  const parts = /^(postgres(?:ql)?:\/\/[^:@/?#]+:)[^/?#]+(@[^@/?#]+\/[^#]*)$/u.exec(input);
  return parts !== null && url.password !== "" && url.href === parts[1] + url.password + parts[2];
}

/**
 * Selects a pinned PostgreSQL TLS configuration only for the explicitly scoped beta tenant.
 * The URL is parsed once: passing it to pg could override its explicit ssl options.
 */
export function privateBetaPgConfig(
  input: Readonly<Record<string, string | undefined>>,
  role: "app_api" | "app_bff_login",
  connectionString: string,
): ClientConfig | undefined {
  const projectRef = input.PRIVATE_BETA_PROJECT_REF;
  const poolerHost = input.PRIVATE_BETA_POOLER_HOST;
  // Either explicit control selects beta. Partial beta configuration cannot select the ordinary pool.
  if (projectRef === undefined && poolerHost === undefined) return undefined;
  try {
    if (!projectRef || !PROJECT_REF.test(projectRef) || !poolerHost || !OFFICIAL_POOLER.test(poolerHost)
      || input.SUPABASE_URL !== `https://${projectRef}.supabase.co`) throw new Error(CONFIG_INVALID);
    const url = new URL(connectionString);
    const username = role + "." + projectRef;
    const password = decodeURIComponent(url.password);
    if (
      Object.keys(input).some(name => input[name] !== undefined && TRUST_OVERRIDES.test(name))
      || (input.NODE_TLS_REJECT_UNAUTHORIZED !== undefined && input.NODE_TLS_REJECT_UNAUTHORIZED !== "1")
      || /[\s\p{White_Space}\p{Cc}#]/u.test(connectionString)
      || (url.href !== connectionString && !(role === "app_bff_login" && serializesBffPasswordOnly(connectionString, url)))
      || (url.protocol !== "postgresql:" && url.protocol !== "postgres:")
      || url.username !== username || !password || /\p{Cc}/u.test(password)
      || url.hostname !== poolerHost || url.port !== "5432"
      || url.pathname !== "/postgres" || url.search !== "?sslmode=verify-full" || url.hash !== ""
    ) throw new Error(CONFIG_INVALID);
    return {
      host: poolerHost,
      port: 5432,
      database: "postgres",
      user: username,
      password,
      ssl: { ca: SUPABASE_OFFICIAL_CA, rejectUnauthorized: true },
    };
  } catch {
    throw new Error(CONFIG_INVALID);
  }
}
