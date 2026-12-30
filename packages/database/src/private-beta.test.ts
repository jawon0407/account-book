import { X509Certificate } from "node:crypto";
import { Client } from "pg";
import { describe, expect, it } from "vitest";
import { privateBetaPgConfig } from "./private-beta.js";

const ref = "betafixtureprojectxy";
const otherRef = "otherfixtureprojectx";
const host = "aws-0-eu-west-1.pooler.supabase.com";
const env = { SUPABASE_URL: `https://${ref}.supabase.co`, PRIVATE_BETA_PROJECT_REF: ref, PRIVATE_BETA_POOLER_HOST: host };
const apiUrl = "postgresql://app_api." + ref + ":fixture%40secret@" + host + ":5432/postgres?sslmode=verify-full";
const bffUrl = apiUrl.replace("app_api.", "app_bff_login.");

describe("private beta node-postgres TLS", () => {
  it.each([["app_api", apiUrl], ["app_bff_login", bffUrl]] as const)(
    "pins the official CA on the actual pg configuration for %s",
    (role, url) => {
      const config = privateBetaPgConfig(env, role, url);
      expect(config).toMatchObject({ user: role + "." + ref, host, port: 5432, database: "postgres", password: "fixture@secret" });
      expect(config).not.toHaveProperty("connectionString");
      const ssl = (new Client(config).ssl) as { ca: string; rejectUnauthorized: boolean };
      expect(ssl.rejectUnauthorized).toBe(true);
      expect(ssl.ca.match(/-----BEGIN CERTIFICATE-----/gu)).toHaveLength(1);
      expect(new X509Certificate(ssl.ca).fingerprint256.replaceAll(":", "")).toBe("807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA");
    },
  );

  it("rejects either partial beta flag but leaves the existing unconfigured path unchanged", () => {
    expect(() => privateBetaPgConfig({ PRIVATE_BETA_PROJECT_REF: ref }, "app_api", apiUrl)).toThrow("PRIVATE_BETA_DB_CONFIG_INVALID");
    expect(() => privateBetaPgConfig({ PRIVATE_BETA_POOLER_HOST: host }, "app_api", apiUrl)).toThrow("PRIVATE_BETA_DB_CONFIG_INVALID");
    expect(privateBetaPgConfig({ SUPABASE_URL: env.SUPABASE_URL }, "app_bff_login",
      "postgresql://fixture@127.0.0.1/postgres")).toBeUndefined();
  });

  it("serializes only BFF password characters and never rewrites the target", () => {
    const raw = bffUrl.replace("fixture%40secret", "fixture:pw@secret");
    expect(privateBetaPgConfig(env, "app_bff_login", raw)).toMatchObject({ password: "fixture:pw@secret" });
    expect(() => privateBetaPgConfig(env, "app_bff_login", raw.replace("/postgres?", "/private/../postgres?")))
      .toThrow("PRIVATE_BETA_DB_CONFIG_INVALID");
    expect(() => privateBetaPgConfig(env, "app_bff_login", raw.replace("fixture:", "fixture\t:")))
      .toThrow("PRIVATE_BETA_DB_CONFIG_INVALID");
    expect(() => privateBetaPgConfig(env, "app_api", raw.replace("app_bff_login.", "app_api.")))
      .toThrow("PRIVATE_BETA_DB_CONFIG_INVALID");
  });

  it.each([
    ["other role", env, bffUrl],
    ["coordinated wrong auth and connection project", { ...env, SUPABASE_URL: `https://${otherRef}.supabase.co` }, apiUrl.replace(ref, otherRef)],
    ["other tenant", env, apiUrl.replace(ref, otherRef)],
    ["other auth project", { ...env, SUPABASE_URL: `https://${otherRef}.supabase.co` }, apiUrl],
    ["other host", { ...env, PRIVATE_BETA_POOLER_HOST: "other.test" }, apiUrl.replace(host, "other.test")],
    ["transaction port", env, apiUrl.replace(":5432", ":6543")],
    ["append SSL override", env, apiUrl + "&sslmode=disable"],
    ["CA from URL", env, apiUrl + "&sslrootcert=other.crt"],
    ["empty fragment", env, apiUrl + "#"],
    ["no hostname verification", env, apiUrl.replace("verify-full", "verify-ca")],
    ["process override", { ...env, NODE_TLS_REJECT_UNAUTHORIZED: "0" }, apiUrl],
    ["ambient pg option", { ...env, PGOPTIONS: "fixture" }, apiUrl],
  ] as const)("fails closed on %s", (_name, input, url) => {
    expect(() => privateBetaPgConfig(input, "app_api", url)).toThrow("PRIVATE_BETA_DB_CONFIG_INVALID");
  });
});
