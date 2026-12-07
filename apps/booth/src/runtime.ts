import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import QRCode from "qrcode";
import { renderSheet } from "@photobooth/renderer";
import { parseTemplateDefinition, type TemplateDefinition } from "@photobooth/template-schema";
import { CameraError, type CameraClient, type CameraHealth } from "./camera";
import type { BoundProject, CloudClient } from "./cloud";
import { httpOrigin, type PrintStationConfig } from "./config";
import type { DiscoveredStation } from "./discover";
import { probeStation, type PrintRequest } from "./print";
import { UploadQueue } from "./queue";

export type Phase = "idle" | "gap" | "countdown" | "capturing" | "review" | "rendering" | "ready" | "failed";

export type PublicState = {
  phase: Phase;
  message: string | null;
  failureCode: string | null;
  shotIndex: number;
  shotCount: number;
  attempt: number;
  retakesLeft: number;
  allowRetake: boolean;
  countdownRemaining: number;
  mirrorPreview: boolean;
  uploadPending: boolean;
  pendingUploads: number;
  printWarning: string | null;
  previewUrl: string | null;
  sheetUrl: string | null;
  station: { name: string; baseUrl: string } | null;
  problem: string | null;
  hasSheet: boolean;
  revision: number;
};

type ShotFile = { shotIndex: number; attempt: number; filePath: string };
type LastSheet = { sessionId: string; filePath: string; preset: string };

const failureText: Record<string, string> = {
  CAMERA_NOT_FOUND: "Periksa kabel USB. Kamera harus tepat satu dan tidak dipakai aplikasi lain.",
  CAMERA_BUSY: "Kamera sibuk. Tutup aplikasi lain yang memegang kamera, lalu mulai sesi baru.",
  CAPTURE_TIMEOUT: "Rana tidak selesai dalam 8 detik.",
  FOCUS_FAILED: "Lensa tidak dapat fokus. Pindah ke fokus manual.",
  RENDER_FAILED: "Gagal menyusun lembar. Foto yang sudah masuk tetap tersimpan.",
};

export class SessionRuntime {
  private generation = 0;
  private busy = false;
  private revision = 0;
  private tail: Promise<void> = Promise.resolve();
  private definition: TemplateDefinition | null = null;
  private downloadUrl: string | null = null;
  private overlay: Buffer | null = null;
  private background: Buffer | null = null;
  private countdownSeconds = 3;
  private gapSeconds = 0;
  private allowRetake = true;
  private maxRetakes = 0;
  private mirrorPreview = false;
  private shots = new Map<number, ShotFile>();
  private previewPath: string | null = null;
  private sheetPath: string | null = null;
  private lastSheet: LastSheet | null = null;
  private sessionId: string | null = null;
  private phase: Phase = "idle";
  private message: string | null = null;
  private failureCode: string | null = null;
  private shotIndex = 0;
  private shotCount = 0;
  private attempt = 1;
  private countdownRemaining = 0;
  private uploadPending = false;
  private printWarning: string | null = null;
  private station: PrintStationConfig | null;

  constructor(
    private readonly deps: {
      dataDir: string;
      problem: string | null;
      camera: CameraClient;
      cloud: CloudClient;
      queue: UploadQueue;
      discover: () => Promise<DiscoveredStation[]>;
      print: (job: PrintRequest) => Promise<void>;
      persistStation: (station: PrintStationConfig | null) => void;
      loadAsset?: (url: string) => Promise<Buffer | null>;
      sleep?: (ms: number) => Promise<void>;
      station: PrintStationConfig | null;
    },
  ) {
    mkdirSync(this.deps.dataDir, { recursive: true });
    this.station = deps.station;
    this.lastSheet = this.readLastSheet();
  }

  async listProjects(): Promise<BoundProject[]> {
    if (this.deps.problem) throw new Error(this.deps.problem);
    return this.deps.cloud.listProjects();
  }

  async start(projectId: string) {
    if (this.deps.problem) throw new Error(this.deps.problem);
    if (this.busy || (this.phase !== "idle" && this.phase !== "ready" && this.phase !== "failed")) {
      throw new Error("Sesi masih berjalan.");
    }
    this.busy = true;
    try {
      const opened = await this.deps.cloud.openSession(projectId);
      const parsed = parseTemplateDefinition(opened.snapshot);
      if (!parsed.ok) throw new Error("Template sesi tidak valid.");
      if (!/^[A-Za-z0-9-]+$/.test(opened.session.id)) throw new Error("Identitas sesi tidak valid.");
      this.definition = parsed.definition;
      this.downloadUrl = opened.downloadUrl;
      this.countdownSeconds = clamp(opened.countdownSeconds ?? parsed.definition.session.countdownSeconds, 1, 10);
      this.gapSeconds = clamp(parsed.definition.session.gapSeconds, 0, 5);
      this.allowRetake = opened.allowRetake ?? parsed.definition.session.allowRetake;
      this.maxRetakes = parsed.definition.session.maxRetakesPerShot;
      this.mirrorPreview = parsed.definition.session.mirrorPreview;
      this.sessionId = opened.session.id;
      this.shotCount = parsed.definition.session.shotCount;
      this.shotIndex = 0;
      this.attempt = 1;
      this.failureCode = null;
      this.printWarning = null;
      this.uploadPending = false;
      this.previewPath = null;
      this.sheetPath = null;
      this.shots.clear();
      const dir = this.sessionDir(opened.session.id);
      await mkdir(path.join(dir, "captures"), { recursive: true });
      this.overlay = await this.loadAsset(opened.assets?.overlayUrl, path.join(dir, "overlay.png"));
      this.background = await this.loadAsset(opened.assets?.backgroundUrl, path.join(dir, "background.jpg"));
      this.track(this.runShot());
    } catch (error) {
      this.busy = false;
      throw error instanceof Error ? error : new Error("Gagal membuka sesi.");
    }
  }

  retake() {
    if (this.phase !== "review") throw new Error("Belum ada foto untuk diulang.");
    if (this.retakesLeft() <= 0) throw new Error("Ulangan untuk foto ini sudah habis.");
    this.attempt += 1;
    this.busy = true;
    this.track(this.runShot());
  }

  next() {
    if (this.phase !== "review") throw new Error("Foto belum siap.");
    if (this.shotIndex + 1 < this.shotCount) {
      this.shotIndex += 1;
      this.attempt = 1;
      this.busy = true;
      this.track(this.runShot());
      return;
    }
    this.phase = "rendering";
    this.message = "Menyusun lembar";
    this.busy = true;
    this.touch();
    this.track(this.render());
  }

  async cancel() {
    if (!this.sessionId || this.phase === "idle" || this.phase === "ready" || this.phase === "failed") {
      throw new Error("Sesi sudah selesai.");
    }
    this.generation += 1;
    const id = this.sessionId;
    this.resetView();
    try {
      await this.deps.cloud.cancel(id);
    } catch {
      /* batal di mesin tetap berlaku meski server tidak terjangkau */
    }
  }

  dismiss() {
    if (this.phase !== "ready" && this.phase !== "failed") throw new Error("Sesi belum selesai.");
    this.resetView();
  }

  async retryUploads() {
    await this.deps.queue.flush(true);
    this.uploadPending = this.sessionId ? this.deps.queue.countFor(this.sessionId) > 0 : false;
    this.touch();
  }

  async reprint() {
    if (!this.lastSheet) throw new Error("Belum ada lembar untuk dikirim ulang.");
    if (!this.station) throw new Error("Print Station belum dipilih.");
    const jpeg = await readFile(this.lastSheet.filePath);
    await this.deps.print({
      station: this.station,
      jpeg,
      sessionId: this.lastSheet.sessionId,
      preset: this.lastSheet.preset,
      copies: 1,
      idempotencyKey: `reprint:${this.lastSheet.sessionId}:${randomUUID()}`,
    });
  }

  async scanStations() {
    return this.deps.discover();
  }

  probeStation(baseUrl: string) {
    return probeStation(baseUrl);
  }

  saveStation(input: { baseUrl: string; name: string; stationKey: string }) {
    const name = input.name.trim();
    const stationKey = input.stationKey.trim();
    if (!name) throw new Error("Nama station kosong.");
    if (!stationKey) throw new Error("Kunci station kosong.");
    this.station = { baseUrl: httpOrigin(input.baseUrl), name, stationKey };
    this.deps.persistStation(this.station);
    this.touch();
  }

  clearStation() {
    this.station = null;
    this.deps.persistStation(null);
    this.touch();
  }

  async cameraHealth(): Promise<CameraHealth> {
    return this.deps.camera.health();
  }

  currentPreview(): string | null {
    return this.phase === "review" ? this.previewPath : null;
  }

  currentSheet(): string | null {
    return this.phase === "ready" ? this.sheetPath : null;
  }

  toPublic(): PublicState {
    const station = this.station;
    return {
      phase: this.phase,
      message: this.message,
      failureCode: this.failureCode,
      shotIndex: this.shotIndex,
      shotCount: this.shotCount,
      attempt: this.attempt,
      retakesLeft: this.retakesLeft(),
      allowRetake: this.allowRetake,
      countdownRemaining: this.countdownRemaining,
      mirrorPreview: this.mirrorPreview,
      uploadPending: this.uploadPending,
      pendingUploads: this.deps.queue.count(),
      printWarning: this.printWarning,
      previewUrl: this.phase === "review" && this.previewPath ? `/media/preview?v=${this.revision}` : null,
      sheetUrl: this.phase === "ready" && this.sheetPath ? `/media/sheet?v=${this.revision}` : null,
      station: station ? { name: station.name, baseUrl: station.baseUrl } : null,
      problem: this.deps.problem,
      hasSheet: this.lastSheet !== null,
      revision: this.revision,
    };
  }

  async settle() {
    let seen = this.tail;
    for (;;) {
      await seen;
      if (this.tail === seen) return;
      seen = this.tail;
    }
  }

  private async runShot() {
    const gen = this.generation;
    try {
      if (this.shotIndex > 0 || this.attempt > 1) {
        this.phase = "gap";
        this.message = "Bersiap";
        this.touch();
        await this.sleep(this.gapSeconds * 1000);
        if (gen !== this.generation) return;
      }
      this.phase = "countdown";
      this.message = null;
      for (let left = this.countdownSeconds; left >= 1; left -= 1) {
        this.countdownRemaining = left;
        this.touch();
        await this.sleep(1000);
        if (gen !== this.generation) return;
      }
      this.phase = "capturing";
      this.message = "Tersenyum";
      this.touch();
      const jpeg = await this.captureWithRetry(gen);
      if (!jpeg || gen !== this.generation) return;
      const filePath = path.join(this.sessionDir(this.sessionId!), "captures", `${this.shotIndex}-a${this.attempt}.jpg`);
      await writeFile(filePath, jpeg);
      this.shots.set(this.shotIndex, { shotIndex: this.shotIndex, attempt: this.attempt, filePath });
      this.previewPath = filePath;
      this.phase = "review";
      this.message = null;
      this.touch();
    } catch (error) {
      if (gen !== this.generation) return;
      const code = error instanceof CameraError ? error.code : "CAPTURE_TIMEOUT";
      await this.fail(code);
    } finally {
      if (gen !== this.generation || this.phase === "review" || this.phase === "failed" || this.phase === "idle") {
        this.busy = false;
      }
    }
  }

  private async captureWithRetry(gen: number): Promise<Buffer | null> {
    try {
      return await this.deps.camera.capture();
    } catch (error) {
      if (!(error instanceof CameraError) || error.code !== "CAMERA_BUSY") throw error;
      await this.sleep(1000);
      if (gen !== this.generation) return null;
      return this.deps.camera.capture();
    }
  }

  private async render() {
    const gen = this.generation;
    const sessionId = this.sessionId;
    const definition = this.definition;
    if (!sessionId || !definition || !this.downloadUrl) {
      await this.fail("RENDER_FAILED");
      return;
    }
    try {
      const shots = [];
      for (let index = 0; index < this.shotCount; index += 1) {
        const shot = this.shots.get(index);
        if (!shot) throw new Error("Foto belum lengkap");
        shots.push({ shotIndex: index, jpegBytes: await readFile(shot.filePath) });
      }
      const qrPng = await QRCode.toBuffer(this.downloadUrl, {
        errorCorrectionLevel: "M",
        width: definition.qr.size,
        margin: 1,
      });
      const jpeg = await renderSheet({
        definition,
        overlayPng: this.overlay,
        background: this.background,
        shots,
        qrPng,
      });
      const filePath = path.join(this.sessionDir(sessionId), "sheet.jpg");
      await writeFile(filePath, jpeg);
      if (gen !== this.generation) return;
      this.sheetPath = filePath;
      this.lastSheet = { sessionId, filePath, preset: definition.canvas.preset };
      this.writeLastSheet(this.lastSheet);
      this.phase = "ready";
      this.message = null;
      this.uploadPending = true;
      this.touch();
      for (const shot of this.shots.values()) {
        this.deps.queue.enqueue({
          sessionId,
          kind: "capture",
          filePath: shot.filePath,
          shotIndex: shot.shotIndex,
          attempt: shot.attempt,
        });
      }
      this.deps.queue.enqueue({ sessionId, kind: "render", filePath, shotIndex: null, attempt: null });
      this.track(this.finishUploads(sessionId));
      this.track(this.dispatchPrint(sessionId, filePath, definition.canvas.preset, `sheet:${sessionId}`));
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Gagal menyusun lembar");
      await this.fail("RENDER_FAILED");
    } finally {
      if (this.phase === "ready" || this.phase === "failed") this.busy = false;
    }
  }

  private async finishUploads(sessionId: string) {
    await this.deps.queue.flush(true);
    if (this.sessionId === sessionId) {
      this.uploadPending = this.deps.queue.countFor(sessionId) > 0;
      this.touch();
    }
  }

  private async dispatchPrint(sessionId: string, filePath: string, preset: string, idempotencyKey: string) {
    if (!this.station) return;
    try {
      const jpeg = await readFile(filePath);
      await this.deps.print({
        station: this.station,
        jpeg,
        sessionId,
        preset,
        copies: 1,
        idempotencyKey,
      });
      if (this.sessionId === sessionId && this.phase === "ready") {
        this.printWarning = null;
        this.touch();
      }
    } catch {
      if (this.sessionId === sessionId && this.phase === "ready") {
        this.printWarning = "Cetak belum terkirim ke station.";
        this.touch();
      }
    }
  }

  private async fail(code: string) {
    const id = this.sessionId;
    this.phase = "failed";
    this.failureCode = code;
    this.message = failureText[code] ?? "Sesi gagal.";
    this.busy = false;
    this.touch();
    if (!id) return;
    try {
      await this.deps.cloud.fail(id, code);
    } catch {
      /* status gagal tetap tampil di kiosk */
    }
  }

  private async loadAsset(url: string | null | undefined, dest: string): Promise<Buffer | null> {
    if (!url) return null;
    try {
      const bytes = this.deps.loadAsset ? await this.deps.loadAsset(url) : await fetchAsset(url);
      if (!bytes) return null;
      await writeFile(dest, bytes);
      return bytes;
    } catch {
      console.error("Berkas template tidak terunduh");
      return null;
    }
  }

  private resetView() {
    this.phase = "idle";
    this.sessionId = null;
    this.message = null;
    this.failureCode = null;
    this.printWarning = null;
    this.uploadPending = false;
    this.previewPath = null;
    this.sheetPath = null;
    this.shotIndex = 0;
    this.attempt = 1;
    this.busy = false;
    this.touch();
  }

  private retakesLeft(): number {
    if (!this.allowRetake) return 0;
    return Math.max(0, this.maxRetakes - (this.attempt - 1));
  }

  private sessionDir(sessionId: string): string {
    return path.join(this.deps.dataDir, "sessions", sessionId);
  }

  private sleep(ms: number) {
    return this.deps.sleep ? this.deps.sleep(ms) : new Promise((resolve) => setTimeout(resolve, ms));
  }

  private track(work: Promise<void>) {
    const current = this.tail;
    this.tail = Promise.all([current, work]).then(
      () => undefined,
      () => undefined,
    );
  }

  private touch() {
    this.revision += 1;
  }

  private lastSheetFile(): string {
    return path.join(this.deps.dataDir, "last-sheet.json");
  }

  private readLastSheet(): LastSheet | null {
    try {
      const raw = JSON.parse(readFileSync(this.lastSheetFile(), "utf8")) as LastSheet;
      if (!raw?.filePath || !raw.sessionId || !raw.preset) return null;
      const relative = path.relative(path.resolve(this.deps.dataDir), path.resolve(raw.filePath));
      if (relative.startsWith("..") || path.isAbsolute(relative) || !existsSync(raw.filePath)) return null;
      return raw;
    } catch {
      return null;
    }
  }

  private writeLastSheet(sheet: LastSheet) {
    writeFileSync(this.lastSheetFile(), JSON.stringify(sheet));
  }
}

async function fetchAsset(url: string): Promise<Buffer | null> {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  return Buffer.from(await response.arrayBuffer());
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}
