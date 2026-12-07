import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export type PrintStationConfig = {
  baseUrl: string;
  name: string;
  stationKey: string;
};

export type BoothConfig = {
  apiBaseUrl: string;
  deviceApiKey: string;
  webBoothUrl: string;
  cameraAgentUrl: string;
  cameraAgentExe: string;
  printStation: PrintStationConfig | null;
};

export type LoadedConfig = {
  configPath: string;
  dataDir: string;
  config: BoothConfig;
  problem: string | null;
};

export function defaultConfigPath(): string {
  if (process.env.BOOTH_CONFIG) return process.env.BOOTH_CONFIG;
  const base = process.env.APPDATA || path.join(os.homedir(), ".config");
  return path.join(base, "photobooth", "booth.json");
}

export function loadConfig(file = defaultConfigPath()): LoadedConfig {
  const dataDir = process.env.BOOTH_DATA_DIR || path.join(path.dirname(file), "data");
  const fallback = emptyConfig();
  if (!existsSync(file)) {
    return {
      configPath: file,
      dataDir,
      config: fallback,
      problem: "Konfigurasi mesin belum ada. Salin booth.config.example.json ke berkas konfigurasi lokal.",
    };
  }
  try {
    const parsed = parseConfig(JSON.parse(readFileSync(file, "utf8")));
    return {
      configPath: file,
      dataDir,
      config: parsed,
      problem: parsed.deviceApiKey ? null : "Kunci perangkat masih kosong.",
    };
  } catch {
    return {
      configPath: file,
      dataDir,
      config: fallback,
      problem: "Berkas konfigurasi tidak valid.",
    };
  }
}

export function saveConfig(file: string, config: BoothConfig) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

export function emptyConfig(): BoothConfig {
  return {
    apiBaseUrl: "http://127.0.0.1:4000",
    deviceApiKey: "",
    webBoothUrl: "http://127.0.0.1:3000/booth",
    cameraAgentUrl: "http://127.0.0.1:4777",
    cameraAgentExe: "",
    printStation: null,
  };
}

function parseConfig(value: unknown): BoothConfig {
  if (!isRecord(value)) throw new Error("Konfigurasi tidak valid");
  const apiBaseUrl = text(value.apiBaseUrl, "http://127.0.0.1:4000").replace(/\/$/, "");
  const webBoothUrl = text(value.webBoothUrl, "http://127.0.0.1:3000/booth");
  const cameraAgentUrl = text(value.cameraAgentUrl, "http://127.0.0.1:4777").replace(/\/$/, "");
  return {
    apiBaseUrl,
    deviceApiKey: text(value.deviceApiKey, ""),
    webBoothUrl,
    cameraAgentUrl,
    cameraAgentExe: text(value.cameraAgentExe, ""),
    printStation: parseStation(value.printStation),
  };
}

function parseStation(value: unknown): PrintStationConfig | null {
  if (value == null) return null;
  if (!isRecord(value)) return null;
  const baseUrl = text(value.baseUrl, "");
  const name = text(value.name, "");
  const stationKey = text(value.stationKey, "");
  if (!baseUrl || !name || !stationKey) return null;
  try {
    return { baseUrl: httpOrigin(baseUrl), name, stationKey };
  } catch {
    return null;
  }
}

export function httpOrigin(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Alamat harus seperti http://192.168.1.20:4780");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Alamat harus diawali http");
  }
  return url.origin;
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
