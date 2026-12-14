// The temporary service exposes only native sign-in and the opted-in ledger reads.
const { createServer } = require('node:https');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');

const origin = 'https://localhost:3420';
const routes = new Set([
  'GET /api/native/auth/entry/availability',
  'POST /api/native/auth/sign-in',
  'POST /api/native/auth/sign-out',
  'GET /api/native/transactions',
]);
if (process.env.KB_PREPARE_LEDGER_READS === '1') {
  for (const route of ['GET /api/native/profile', 'GET /api/native/accounts', 'GET /api/native/categories',
    'GET /api/native/ledger-summary', 'GET /api/native/auth/session', 'POST /api/native/auth/session/refresh']) routes.add(route);
}
const bankPilot = process.env.KB_BANK_PILOT_ROUTES === '1';
if (bankPilot) {
  for (const route of ['GET /api/native/collector', 'PATCH /api/native/collector', 'GET /api/native/collector/consent',
    'PATCH /api/native/collector/consent', 'GET /api/native/notification-transactions/pilot',
    'POST /api/native/notification-transactions/pilot', 'DELETE /api/native/notification-transactions/pilot',
    'POST /api/native/notification-transactions']) routes.add(route);
}
const receiptLookup = /^\/api\/native\/notification-transactions\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/u;

async function run() {
  if (typeof process.send !== 'function') throw Error();
  const app = createRequire(resolve('package.json'))('next')({
    dev: false, dir: process.cwd(), hostname: 'localhost', port: 3420,
  });
  await app.prepare();
  const handle = app.getRequestHandler();
  const server = createServer({
    cert: readFileSync('certificates/localhost.pem'),
    key: readFileSync('certificates/localhost-key.pem'),
  }, (req, res) => {
    let url;
    try { url = new URL(req.url, origin); } catch { res.writeHead(400).end(); return; }
    const allowed = routes.has(`${req.method} ${url.pathname}`) ||
      (bankPilot && req.method === 'GET' && receiptLookup.test(url.pathname));
    if (req.headers.host !== 'localhost:3420' || url.origin !== origin || !allowed) {
      res.writeHead(404, { 'cache-control': 'no-store' }).end();
      return;
    }
    void handle(req, res).catch(() => res.destroy());
  });
  server.on('error', () => process.exit(1));
  process.on('disconnect', () => process.exit());
  server.listen(3420, '127.0.0.1', () => process.send('listening'));
}

run().catch(() => process.exit(1));
