import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

function readEnv(dir, file) {
  const path = resolve(dir, file);
  return existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
}

export function preprodEnv(uiRoot) {
  const root = resolve(uiRoot, "..");
  const rootEnv = readEnv(root, ".env");
  const uiEnv = { ...readEnv(uiRoot, ".env"), ...readEnv(uiRoot, ".env.local") };
  const deploymentPath = (key, fallback) => {
    const path = uiEnv[key]?.trim() || process.env[key]?.trim();
    return path ? resolve(uiRoot, path) : resolve(root, rootEnv[key]?.trim() || fallback);
  };

  return {
    blockfrostKey: uiEnv.BLOCKFROST_PROJECT_ID?.trim() || "",
    koiosUrl: uiEnv.KOIOS_URL?.trim() || process.env.KOIOS_URL?.trim() ||
      rootEnv.KOIOS_URL?.trim() || "https://preprod.koios.rest/api/v1",
    settingsPath: deploymentPath("SETTINGS_FILE", "off-chain/settings.json"),
    bondPath: deploymentPath("BOND_FILE", "off-chain/bondra.json"),
  };
}
