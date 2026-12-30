import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import * as main from "../main.js";
import { startHerokuBetaApi } from "./heroku-api.js";

const ref = "betafixtureprojectxy";
const fakePassword = "fixture-only-p%40ssword";
const pooler = "aws-0-eu-west-1.pooler.supabase.com";
const validUrl = `postgresql://app_api.${ref}:${fakePassword}@${pooler}:5432/postgres?sslmode=verify-full`;
const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const acceptedKey = createPublicKey(keys.privateKey).export({ type: "spki", format: "der" }).toString("base64url");
const validMarker = { project_ref: ref, role: "app_api", database: "postgres" };

const config = (): NodeJS.ProcessEnv => ({
  NODE_ENV: "production",
  PORT: "41926",
  API_HOST: "127.0.0.1",
  API_PORT: "3001",
  SUPABASE_URL: `https://${ref}.supabase.co`,
  PRIVATE_BETA_PROJECT_REF: ref,
  PRIVATE_BETA_POOLER_HOST: pooler,
  API_DATABASE_URL: validUrl,
  BFF_AUTH_DISABLED: "true",
  BFF_JWT_ACCEPTED_KIDS: '["fixture"]',
  BFF_JWT_PUBLIC_KEYS: JSON.stringify({ fixture: acceptedKey }),
});

describe("Heroku personal beta API startup", () => {
  it("verifies the marker before starting with the dyno port, not stale local listener settings", async () => {
    const input = config();
    const observed: string[] = [];
    await startHerokuBetaApi(input, {
      readMarker: async (url) => {
        expect(url).toBe(validUrl);
        observed.push("marker");
        return [validMarker];
      },
      listen: async () => {
        observed.push("listen");
        expect(input.API_PORT).toBe("41926");
        expect(input.API_HOST).toBe("0.0.0.0");
        expect(input.BFF_AUTH_DISABLED).toBe("true");
      },
    });
    expect(observed).toEqual(["marker", "listen"]);
  });

  it.each([
    ["missing all config", {}],
    ["missing assigned port", { ...config(), PORT: undefined }],
    ["non-numeric assigned port", { ...config(), PORT: "3001;node" }],
    ["assigned port out of range", { ...config(), PORT: "65536" }],
    ["development mode", { ...config(), NODE_ENV: "development" }],
    ["missing keyring", { ...config(), BFF_JWT_PUBLIC_KEYS: undefined }],
    ["different auth project", { ...config(), SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co" }],
    ["different database project", { ...config(), API_DATABASE_URL: validUrl.replace(ref, "abcdefghijklmnopqrst") }],
    ["administrator role", { ...config(), API_DATABASE_URL: validUrl.replace("app_api.", "postgres.") }],
    ["wrong database", { ...config(), API_DATABASE_URL: validUrl.replace("/postgres?", "/other?") }],
    ["wrong pooler host", { ...config(), API_DATABASE_URL: validUrl.replace(pooler, "aws-1-eu-west-1.pooler.supabase.com") }],
    ["untrusted non-Supabase host even when configured", { ...config(), PRIVATE_BETA_POOLER_HOST: pooler + ".example.invalid", API_DATABASE_URL: validUrl.replace(pooler, pooler + ".example.invalid") }],
    ["missing independent beta project reference", { ...config(), PRIVATE_BETA_PROJECT_REF: undefined }],
    ["loopback host", { ...config(), API_DATABASE_URL: validUrl.replace(pooler, "127.0.0.1") }],
    ["transaction pool port", { ...config(), API_DATABASE_URL: validUrl.replace(":5432/", ":6543/") }],
    ["weaker TLS", { ...config(), API_DATABASE_URL: validUrl.replace("verify-full", "require") }],
    ["duplicate TLS mode", { ...config(), API_DATABASE_URL: `${validUrl}&sslmode=disable` }],
    ["encoded connection override", { ...config(), API_DATABASE_URL: `${validUrl}&%68ost=other.invalid` }],
    ["SQL startup options", { ...config(), API_DATABASE_URL: `${validUrl}&options=anything` }],
    ["invalid escaped password", { ...config(), API_DATABASE_URL: validUrl.replace(fakePassword, "bad%XZ") }],
    ["ambient connection options", { ...config(), PGOPTIONS: "fixture-only-extra-options" }],
    ["TLS certificate verification disabled", { ...config(), NODE_TLS_REJECT_UNAUTHORIZED: "0" }],
    ["non-platform TLS trust roots", { ...config(), NODE_EXTRA_CA_CERTS: "fixture-only-custom-roots" }],
    ["unplanned database add-on", { ...config(), DATABASE_URL: "fixture-only-undesired-value" }],
    ["BFF private key in the API", { ...config(), BFF_JWT_PRIVATE_KEY: "fixture-only-private-key" }],
    ["previous BFF session keys in the API", { ...config(), AUTH_TOKEN_PREVIOUS_KEYS: "fixture-only-old-key" }],
  ])("blocks %s without attempting a connection or opening HTTP", async (_case, input) => {
    const readMarker = vi.fn(async () => [validMarker]);
    const listen = vi.fn();
    await expect(startHerokuBetaApi(input, { readMarker, listen })).rejects.toThrow(/^PRIVATE_BETA_CONFIG_INVALID$/u);
    expect(readMarker).not.toHaveBeenCalled();
    expect(listen).not.toHaveBeenCalled();
  });

  it.each([
    ["no marker", []],
    ["duplicate markers", [validMarker, validMarker]],
    ["other marker", [{ ...validMarker, project_ref: "abcdefghijklmnopqrst" }]],
    ["wrong connected role", [{ ...validMarker, role: "postgres" }]],
    ["wrong connected database", [{ ...validMarker, database: "other" }]],
  ])("does not listen after %s", async (_case, rows) => {
    const listen = vi.fn();
    await expect(startHerokuBetaApi(config(), { readMarker: async () => rows, listen }))
      .rejects.toThrow(/^PRIVATE_BETA_DB_UNVERIFIED$/u);
    expect(listen).not.toHaveBeenCalled();
  });

  it("hides database error content and fails closed without serving requests", async () => {
    const listen = vi.fn();
    await expect(startHerokuBetaApi(config(), {
      readMarker: async () => { throw new Error(`unexpected detail: ${validUrl}`); },
      listen,
    })).rejects.toThrow(/^PRIVATE_BETA_DB_UNVERIFIED$/u);
    expect(listen).not.toHaveBeenCalled();
  });

  it("requires Nest to throw instead of aborting, and hides its startup error content", async () => {
    const start = vi.spyOn(main, "bootstrap").mockRejectedValueOnce(new Error(`startup detail: ${validUrl}`));
    const previousEnv = process.env;
    try {
      process.env = config();
      await expect(startHerokuBetaApi(process.env, { readMarker: async () => [validMarker] }))
        .rejects.toThrow(/^PRIVATE_BETA_API_START_FAILED$/u);
      expect(start).toHaveBeenCalledExactlyOnceWith({ abortOnError: false });
    } finally {
      process.env = previousEnv;
      start.mockRestore();
    }
  });

  it("does not validate a detached environment when the real listener would read process.env", async () => {
    const readMarker = vi.fn(async () => { throw new Error("must not access a DB"); });
    await expect(startHerokuBetaApi(config(), { readMarker })).rejects.toThrow(/^PRIVATE_BETA_CONFIG_INVALID$/u);
    expect(readMarker).not.toHaveBeenCalled();
  });
});
