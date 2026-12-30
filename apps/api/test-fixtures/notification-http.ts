import { generateKeyPairSync } from "node:crypto";
import { Test } from "@nestjs/testing";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { Pool } from "pg";
import { AppModule } from "../src/app.module.js";
import {
  ACCESS_TOKEN_VERIFIER,
  DelegatedJwtVerifier,
} from "../src/auth/jwt-verifier.js";
import { createApiFastifyAdapter } from "../src/common/request-context.js";
import {
  configureApiApplication,
  registerRequestBodyParsers,
} from "../src/main.js";
import { API_DATABASE_POOL } from "../src/me/me.module.js";
import { REPLAY_STORE } from "../src/persistence/replay-store.js";
import { UserDatabase } from "../src/core/user-database.js";
import { NotificationTransactionsRepository } from "../src/notification-transactions/notification-transactions.repository.js";
import { syntheticNotificationRepository } from "../src/notification-transactions/synthetic-policy.js";
import { DelegatedJwtSigner } from "../../web/src/server/security/delegated-jwt-signer.js";
import { DelegatedApiClient } from "../../web/src/server/http/delegated-api-client.js";

/** 폐기용 DB에서 실제 Nest 라우팅·서명 검증을 사용한다. 교차 출처 저장소 주입은 테스트 전용이다. */
export async function notificationHttpFixture(
  pool: Pool,
  userId: string,
  repository?: NotificationTransactionsRepository,
) {
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const used = new Set<string>();
  const replay = {
    consume: async (digest: Uint8Array) => {
      const key = Buffer.from(digest).toString("hex");
      if (used.has(key)) return false;
      used.add(key);
      return true;
    },
  };
  const verifier = new DelegatedJwtVerifier({
    authDisabled: false,
    acceptedKids: ["chain"],
    keyring: { chain: keys.publicKey },
    replayStore: replay,
  });
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(API_DATABASE_POOL)
    .useValue(pool)
    .overrideProvider(REPLAY_STORE)
    .useValue(replay)
    .overrideProvider(ACCESS_TOKEN_VERIFIER)
    .useValue(verifier)
    .overrideProvider(NotificationTransactionsRepository)
    .useValue(
      repository ??
        syntheticNotificationRepository(new UserDatabase(pool), {
          NODE_ENV: "development",
          NOTIFICATION_INGESTION_MODE: "synthetic",
          NOTIFICATION_TEST_USER_ID: userId,
          API_HOST: "127.0.0.1",
          API_DATABASE_URL: pool.options.connectionString,
        }),
    )
    .compile();
  const app = module.createNestApplication<NestFastifyApplication>(
    createApiFastifyAdapter(),
    { logger: false },
  );
  registerRequestBodyParsers(app);
  await configureApiApplication(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const signer = new DelegatedJwtSigner({
    keyId: "chain",
    privateKey: keys.privateKey,
    now: () => new Date(),
  });
  const client = new DelegatedApiClient(
    new URL("https://api.example.test"),
    signer,
    async (input, init) => {
      const req = new Request(input, init);
      const response = await app.inject({
        method: req.method as "GET" | "POST",
        url: new URL(req.url).pathname,
        headers: Object.fromEntries(req.headers),
        ...(req.method === "POST" ? { payload: await req.text() } : {}),
      });
      return new Response(response.body, {
        status: response.statusCode,
        headers: { "content-type": "application/json" },
      });
    },
  );
  return { client, close: () => app.close() };
}
