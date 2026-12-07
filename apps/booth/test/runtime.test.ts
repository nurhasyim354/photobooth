import { writeFileSync } from "node:fs";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { once } from "node:events";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { layoutForPreset, type TemplateDefinition } from "@photobooth/template-schema";
import { CameraError, type CameraClient } from "../src/camera";
import { loadConfig, saveConfig, emptyConfig } from "../src/config";
import { createRuntime } from "../src/create-runtime";
import type { CloudClient, OpenedSession } from "../src/cloud";
import { parsePrintStations } from "../src/discover";
import { startBoothApi } from "../src/local-api";
import type { PrintRequest } from "../src/print";
import { UploadQueue } from "../src/queue";
import { SessionRuntime } from "../src/runtime";
import { superviseCameraAgent } from "../src/supervise";

const definition = layoutForPreset("Uji", "4x6", 1);
const jpeg = await sharp({ create: { width: 80, height: 60, channels: 3, background: "red" } }).jpeg().toBuffer();

function opened(snapshot: TemplateDefinition = definition): OpenedSession {
  return {
    session: { id: "sess-1", publicCode: "a".repeat(21), shotCount: snapshot.session.shotCount },
    snapshot,
    downloadUrl: `http://127.0.0.1:3000/s/${"a".repeat(21)}`,
    countdownSeconds: 1,
    allowRetake: snapshot.session.allowRetake,
    assets: { overlayUrl: null, backgroundUrl: null },
  };
}

function harness(options?: {
  snapshot?: TemplateDefinition;
  capture?: () => Promise<Buffer>;
  station?: PrintRequest["station"] | null;
  failUpload?: () => boolean;
  sleep?: (ms: number) => Promise<void>;
}) {
  const uploads: string[] = [];
  const fails: string[] = [];
  const prints: string[] = [];
  const cancels: string[] = [];
  const cloud: CloudClient = {
    async listProjects() {
      return [{ id: "11111111-1111-1111-1111-111111111111", name: "Acara", venue: "Aula" }];
    },
    async openSession() {
      return opened(options?.snapshot);
    },
    async uploadCapture(_sessionId, shotIndex, attempt) {
      if (options?.failUpload?.()) throw new Error("offline");
      uploads.push(`c:${shotIndex}:${attempt}`);
    },
    async uploadRender() {
      if (options?.failUpload?.()) throw new Error("offline");
      uploads.push("render");
    },
    async fail(_sessionId, code) {
      fails.push(code);
    },
    async cancel(sessionId) {
      cancels.push(sessionId);
    },
  };
  const camera: CameraClient = {
    async health() {
      return "ready";
    },
    capture: options?.capture ?? (async () => jpeg),
  };
  let dir = "";
  const printsSeen: PrintRequest[] = [];
  const runtimePromise = mkdtemp(path.join(os.tmpdir(), "booth-")).then((dataDir) => {
    dir = dataDir;
    const queue = new UploadQueue(path.join(dataDir, "queue.sqlite"), async (row) => {
      if (row.kind === "capture") await cloud.uploadCapture(row.session_id, row.shot_index ?? 0, row.attempt ?? 1, jpeg);
      else await cloud.uploadRender(row.session_id, jpeg);
    });
    const runtime = new SessionRuntime({
      dataDir,
      problem: null,
      camera,
      cloud,
      queue,
      discover: async () => [{ name: "Meja", baseUrl: "http://192.168.1.20:4780" }],
      print: async (job) => {
        prints.push(job.idempotencyKey);
        printsSeen.push(job);
        if (job.station.stationKey === "tolak") throw new Error("ditolak");
      },
      persistStation: () => undefined,
      sleep: options?.sleep ?? (async () => undefined),
      station: options?.station === undefined ? null : options.station,
    });
    return { runtime, queue, dataDir };
  });
  return {
    uploads,
    fails,
    prints,
    cancels,
    printsSeen,
    async open() {
      return runtimePromise;
    },
    dir: () => dir,
  };
}

describe("runtime booth", () => {
  const closers: Array<() => void> = [];
  afterEach(() => {
    for (const close of closers) close();
    closers.length = 0;
  });

  it("memotret, menyimpan byte kamera apa adanya, merender, mengunggah, dan mengirim ke station", async () => {
    const box = harness({
      station: { baseUrl: "http://127.0.0.1:4780", name: "Meja", stationKey: "rahasia" },
    });
    const { runtime } = await box.open();
    await runtime.start("11111111-1111-1111-1111-111111111111");
    await runtime.settle();
    expect(runtime.toPublic().phase).toBe("review");
    const saved = await readFile(path.join(box.dir(), "sessions", "sess-1", "captures", "0-a1.jpg"));
    expect(saved.equals(jpeg)).toBe(true);
    runtime.next();
    await runtime.settle();
    const state = runtime.toPublic();
    expect(state.phase).toBe("ready");
    expect(state.uploadPending).toBe(false);
    expect(state.printWarning).toBeNull();
    expect(state.station?.name).toBe("Meja");
    expect(state.station).not.toHaveProperty("stationKey");
    expect(box.uploads).toEqual(["c:0:1", "render"]);
    expect(box.prints).toEqual(["sheet:sess-1"]);
    const sheet = await readFile(path.join(box.dir(), "sessions", "sess-1", "sheet.jpg"));
    expect(sheet[0]).toBe(0xff);
    await runtime.reprint();
    expect(box.prints[1]?.startsWith("reprint:sess-1:")).toBe(true);
  });

  it("retake menaikkan attempt dan tidak memakai foto lama", async () => {
    const shots = [jpeg, await sharp({ create: { width: 40, height: 30, channels: 3, background: "blue" } }).jpeg().toBuffer()];
    let call = 0;
    const box = harness({
      capture: async () => shots[Math.min(call++, shots.length - 1)]!,
    });
    const { runtime } = await box.open();
    await runtime.start("11111111-1111-1111-1111-111111111111");
    await runtime.settle();
    expect(runtime.toPublic().retakesLeft).toBe(2);
    runtime.retake();
    await runtime.settle();
    expect(runtime.toPublic().attempt).toBe(2);
    const second = await readFile(path.join(box.dir(), "sessions", "sess-1", "captures", "0-a2.jpg"));
    expect(second.equals(shots[1]!)).toBe(true);
    runtime.next();
    await runtime.settle();
    expect(box.uploads[0]).toBe("c:0:2");
  });

  it("lanjut ke shot berikutnya sebelum merender", async () => {
    const two = layoutForPreset("Dua", "4x6", 2);
    const box = harness({ snapshot: two });
    const { runtime } = await box.open();
    await runtime.start("11111111-1111-1111-1111-111111111111");
    await runtime.settle();
    runtime.next();
    await runtime.settle();
    expect(runtime.toPublic().phase).toBe("review");
    expect(runtime.toPublic().shotIndex).toBe(1);
    runtime.next();
    await runtime.settle();
    expect(runtime.toPublic().phase).toBe("ready");
    expect(box.uploads.filter((item) => item.startsWith("c:"))).toEqual(["c:0:1", "c:1:1"]);
  });

  it("mengulang sekali saat kamera sibuk, lalu gagal bila masih sibuk", async () => {
    let calls = 0;
    const busy = harness({
      capture: async () => {
        calls += 1;
        if (calls === 1) throw new CameraError("CAMERA_BUSY");
        return jpeg;
      },
    });
    const first = await busy.open();
    await first.runtime.start("11111111-1111-1111-1111-111111111111");
    await first.runtime.settle();
    expect(first.runtime.toPublic().phase).toBe("review");
    expect(calls).toBe(2);

    calls = 0;
    const stuck = harness({
      capture: async () => {
        calls += 1;
        throw new CameraError("CAMERA_BUSY");
      },
    });
    const second = await stuck.open();
    await second.runtime.start("11111111-1111-1111-1111-111111111111");
    await second.runtime.settle();
    expect(second.runtime.toPublic().phase).toBe("failed");
    expect(second.runtime.toPublic().failureCode).toBe("CAMERA_BUSY");
    expect(stuck.fails).toEqual(["CAMERA_BUSY"]);
    expect(calls).toBe(2);
    const captures = await readdir(path.join(stuck.dir(), "sessions", "sess-1", "captures")).catch(() => []);
    expect(captures).toEqual([]);
  });

  it("tanpa station tidak mengirim cetak, kegagalan cetak tidak membatalkan sesi", async () => {
    const quiet = harness();
    const first = await quiet.open();
    await first.runtime.start("11111111-1111-1111-1111-111111111111");
    await first.runtime.settle();
    first.runtime.next();
    await first.runtime.settle();
    expect(quiet.prints).toEqual([]);
    expect(first.runtime.toPublic().phase).toBe("ready");

    const noisy = harness({
      station: { baseUrl: "http://127.0.0.1:4780", name: "Meja", stationKey: "tolak" },
    });
    const second = await noisy.open();
    await second.runtime.start("11111111-1111-1111-1111-111111111111");
    await second.runtime.settle();
    second.runtime.next();
    await second.runtime.settle();
    expect(second.runtime.toPublic().phase).toBe("ready");
    expect(second.runtime.toPublic().printWarning).toContain("belum terkirim");
  });

  it("menyimpan unggahan yang gagal lalu mengirimnya saat dicoba lagi", async () => {
    let offline = true;
    const box = harness({ failUpload: () => offline });
    const { runtime } = await box.open();
    await runtime.start("11111111-1111-1111-1111-111111111111");
    await runtime.settle();
    runtime.next();
    await runtime.settle();
    expect(runtime.toPublic().phase).toBe("ready");
    expect(runtime.toPublic().uploadPending).toBe(true);
    expect(box.uploads).toEqual([]);
    offline = false;
    await runtime.retryUploads();
    expect(runtime.toPublic().uploadPending).toBe(false);
    expect(box.uploads).toEqual(["c:0:1", "render"]);
  });

  it("batal saat hitung mundur tidak memotret", async () => {
    let release: () => void = () => undefined;
    let calls = 0;
    const box = harness({
      capture: async () => {
        calls += 1;
        return jpeg;
      },
      sleep: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    });
    const { runtime } = await box.open();
    await runtime.start("11111111-1111-1111-1111-111111111111");
    expect(runtime.toPublic().phase).toBe("countdown");
    await runtime.cancel();
    release();
    await runtime.settle();
    expect(runtime.toPublic().phase).toBe("idle");
    expect(calls).toBe(0);
    expect(box.cancels).toEqual(["sess-1"]);
  });

  it("api lokal hanya di loopback dan menolak origin lain", async () => {
    const box = harness();
    const { runtime } = await box.open();
    const server = startBoothApi(runtime, { port: 0, allowedOrigin: "http://127.0.0.1:3000" });
    closers.push(() => server.close());
    await once(server, "listening");
    const address = server.address() as AddressInfo;
    expect(address.address).toBe("127.0.0.1");
    const blocked = await fetch(`http://127.0.0.1:${address.port}/state`, {
      headers: { Origin: "http://evil.example" },
    });
    expect(blocked.status).toBe(403);
    const allowed = await fetch(`http://127.0.0.1:${address.port}/state`, {
      headers: { Origin: "http://localhost:3000" },
    });
    expect(allowed.status).toBe(200);
    const body = (await allowed.json()) as { phase: string; station: { stationKey?: string } | null };
    expect(body.phase).toBe("idle");
    expect(body.station).toBeNull();
  });

  it("mDNS membaca PTR, SRV, dan A", () => {
    const packet = samplePacket();
    expect(parsePrintStations(packet)).toEqual([{ name: "Meja", baseUrl: "http://192.168.1.20:4780" }]);
  });

  it("menjalankan ulang camera-agent bila proses yang di-spawn mati", async () => {
    let spawns = 0;
    let exit: () => void = () => undefined;
    const supervisor = superviseCameraAgent({
      url: "http://127.0.0.1:4777",
      exe: "camera-agent.exe",
      intervalMs: 20,
      ping: async () => false,
      spawnProcess: () => {
        spawns += 1;
        return {
          kill() {
            return undefined;
          },
          onExit(callback) {
            exit = callback;
          },
        };
      },
    });
    closers.push(() => supervisor.stop());
    await waitFor(() => spawns === 1);
    exit();
    await waitFor(() => spawns === 2);
    supervisor.stop();
  });

  it("membuat folder data sebelum membuka antrian", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "booth-cfg-"));
    const configPath = path.join(root, "booth.json");
    const config = emptyConfig();
    config.deviceApiKey = "kunci-uji";
    saveConfig(configPath, config);
    const loaded = loadConfig(configPath);
    expect(loaded.problem).toBeNull();
    const { runtime, queue } = createRuntime(loaded);
    closers.push(() => queue.close());
    expect(runtime.toPublic().phase).toBe("idle");
    writeFileSync(path.join(loaded.dataDir, "ada.txt"), "ok");
  });

  it("kode booth tidak memuat EDSDK atau spooler", async () => {
    const dir = path.join(process.cwd(), "src");
    const files = (await readdir(dir)).filter((file) => file.endsWith(".ts"));
    const text = (await Promise.all(files.map((file) => readFile(path.join(dir, file), "utf8")))).join("\n");
    expect(text).not.toMatch(/EDSDK|EdsInitialize|winspool|PrintTo|Start-Process/i);
  });
});

function samplePacket(): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0x8400, 2);
  header.writeUInt16BE(3, 6);
  const ptrName = encodeName("_photobooth-print._tcp.local");
  const instance = encodeName("Meja._photobooth-print._tcp.local");
  const ptr = Buffer.concat([
    ptrName,
    Buffer.from([0x00, 0x0c, 0x00, 0x01, 0x00, 0x00, 0x00, 0x10]),
    u16(instance.length),
    instance,
  ]);
  const target = encodeName("meja.local");
  const srvData = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x00]), u16(4780), target]);
  const srv = Buffer.concat([
    instance,
    Buffer.from([0x00, 0x21, 0x00, 0x01, 0x00, 0x00, 0x00, 0x10]),
    u16(srvData.length),
    srvData,
  ]);
  const address = Buffer.from([192, 168, 1, 20]);
  const a = Buffer.concat([
    target,
    Buffer.from([0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x10]),
    u16(4),
    address,
  ]);
  return Buffer.concat([header, ptr, srv, a]);
}

function encodeName(name: string): Buffer {
  const labels = name.split(".").filter(Boolean).map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)]));
  return Buffer.concat([...labels, Buffer.from([0])]);
}

function u16(value: number): Buffer {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16BE(value);
  return buffer;
}

async function waitFor(ready: () => boolean) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("kondisi tidak tercapai");
}
