import { createDatabaseClient } from "@account-book/database";
import { privateBetaPgConfig } from "@account-book/database/private-beta";

// Named lookup of the denied schema can itself raise 42501. OID predicates inspect only
// the two intended ACLs without requiring additional grants or reading any app rows.
const verifyPermissions = `
  with acl as (
    select n.nspname as schema_name, c.relname as table_name,
      pg_catalog.has_schema_privilege(current_user, n.oid, 'USAGE') as can_use,
      pg_catalog.has_table_privilege(current_user, c.oid, 'SELECT') as can_read
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where (n.nspname, c.relname) in
      (('app_private', 'auth_sessions'), ('finance', 'transaction_history'))
      and c.relkind in ('r', 'p')
  )
  select current_user = 'app_bff_login' and session_user = 'app_bff_login'
    and (select can_use and can_read from acl where schema_name = 'app_private' and table_name = 'auth_sessions') is true
    and (select not can_use and not can_read from acl where schema_name = 'finance' and table_name = 'transaction_history') is true
    as ready
`;

let phase = "target";
let pool;
let client;
try {
  if (process.env.AUTH_ADAPTER_MODE === "fake") throw new Error();
  const config = privateBetaPgConfig(process.env, "app_bff_login", process.env.DATABASE_URL);
  if (!config) throw new Error();
  phase = "tls";
  pool = createDatabaseClient({ ...config, connectionTimeoutMillis: 8000, query_timeout: 8000 }).$client;
  client = await pool.connect();
  if (client.connection.stream.authorized !== true) throw new Error();
  phase = "permissions";
  const { rows } = await client.query(verifyPermissions);
  if (rows.length !== 1 || rows[0].ready !== true) throw new Error();
  console.log("PRIVATE_BETA_PREFLIGHT tls=verified role=app_bff_login sessions=readable ledger=denied");
} catch {
  console.error(`PRIVATE_BETA_PREFLIGHT_FAILED ${phase}`);
  process.exitCode = 1;
} finally {
  client?.release();
  if (pool) await pool.end();
}
