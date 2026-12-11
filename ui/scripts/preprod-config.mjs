#!/usr/bin/env node
/**
 * Write ui/public/deployment.json for the preprod frontend.
 *
 * Inputs (ui/.env, then ../.env, then the process environment):
 *   KOIOS_URL                                 — keyless preprod endpoint
 *                                               (recommended: https://preprod.koios.rest/api/v1)
 *   or BLOCKFROST_PROJECT_ID                  — a preprod project id from
 *                                               ui/.env or ui/.env.local;
 *                                               the server-side /blockfrost
 *                                               proxy injects it, so it is
 *                                               never written to the public
 *                                               file
 *   SETTINGS_FILE                             — Settings deployment
 *                                               (default: ../off-chain/settings.json)
 *   BOND_FILE                                 — optional bond deployment
 *                                               (default: ../off-chain/bondra.json)
 *
 * Output (public, served at /deployment.json): the network, the provider, the
 * Settings instance the desk is bound to, and the bond's coupon terms.
 * Never writes a mnemonic or a provider key.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiRoot = resolve(here, "..");
const repoRoot = resolve(uiRoot, "..");

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const [, key, raw] = m;
    if (process.env[key] !== undefined) continue;
    process.env[key] = raw.replace(/^["']|["']$/g, "");
  }
}

loadEnvFile(resolve(uiRoot, ".env"));
loadEnvFile(resolve(uiRoot, ".env.local"));

const koiosUrl = (process.env.KOIOS_URL ?? "").trim();
const key = (process.env.BLOCKFROST_PROJECT_ID ?? "").trim();

// Both providers are reached through same-origin proxies that `just frontend`
// runs (browsers get no CORS from either). The Blockfrost key is injected into
// the proxy request server-side by vite.config.ts, so the public deployment
// file only ever names a path — never the key itself.
const provider = key
  ? { kind: "blockfrost", baseUrl: "/blockfrost" }
  : koiosUrl
    ? { kind: "koios", url: "/koios" }
    : null;

if (!provider) {
  console.error(
    "No preprod provider. Copy ui/.env.example to ui/.env and set either\n" +
      "KOIOS_URL (keyless, e.g. https://preprod.koios.rest/api/v1) or\n" +
      "BLOCKFROST_PROJECT_ID (a preprod project id; it stays server-side).",
  );
  process.exit(1);
}

// Paths in ui/.env are relative to ui/ (the file that sets them); defaults are
// relative to the repo root.
const settingsPath = process.env.SETTINGS_FILE
  ? resolve(uiRoot, process.env.SETTINGS_FILE)
  : resolve(repoRoot, "off-chain/settings.json");
if (!existsSync(settingsPath)) {
  console.error(
    `No Settings deployment at ${settingsPath}.\n` +
      "Launch one on preprod first:\n" +
      "  cd off-chain && npx tsx src/cli.ts settings-init 0\n" +
      "(needs CARDANO_NETWORK=preprod, a provider and a funded preprod MNEMONIC)",
  );
  process.exit(1);
}
const settings = JSON.parse(readFileSync(settingsPath, "utf8"));

const bondPath = process.env.BOND_FILE
  ? resolve(uiRoot, process.env.BOND_FILE)
  : resolve(repoRoot, "off-chain/bondra.json");
let interval = 10_000;
let bond;
if (existsSync(bondPath)) {
  const file = JSON.parse(readFileSync(bondPath, "utf8"));
  interval = file?.bondConfig?.interval ?? interval;
  if (file?.bondConfig) {
    bond = {
      principal: file.bondConfig.principal,
      coupons: file.bondConfig.amounts,
    };
  }
}

const deployment = {
  network: "preprod",
  provider,
  settings,
  interval,
  ...(bond ? { bond } : {}),
};

const target = resolve(uiRoot, "public", "deployment.json");
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify(deployment, null, 2)}\n`);
console.log(`wrote ${target}`);
console.log(`  network:  preprod`);
console.log(`  settings: ${settings.seedUtxo?.txHash ?? "?"}#${settings.seedUtxo?.outputIndex ?? "?"}`);
console.log(`  provider: ${provider.kind}${provider.kind === "koios" ? " (keyless)" : " (server proxy)"}`);
console.log("  no secret is written; mnemonic and provider key stay in ui/.env (gitignored).");
