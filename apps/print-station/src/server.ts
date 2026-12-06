import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export type JobStatus = "queued" | "printing" | "printed" | "failed";

export type PrintJob = {
  id: string;
  status: JobStatus;
  copies: number;
  preset: string;
  sessionId: string;
  filePath: string;
  error: string | null;
  idempotencyKey: string;
};

export interface Spooler {
  printJpeg(input: { filePath: string; printerName: string; copies: number; preset: string }): Promise<void>;
}

type CreateJobInput = {
  idempotencyKey: string;
  copies: number;
  preset: string;
  sessionId: string;
  jpeg: Buffer;
};

const presets = new Set(["2x6", "4x6", "6x4", "custom"]);

export class JobQueue {
  private jobs: PrintJob[] = [];
  private printing = new Map<string, Promise<void>>();

  constructor(
    private readonly spooler: Spooler,
    private readonly dataDir: string,
    private readonly printerName: string,
  ) {}

  list(): PrintJob[] {
    return [...this.jobs].reverse();
  }

  get(id: string): PrintJob | undefined {
    return this.jobs.find((job) => job.id === id);
  }

  async enqueue(input: CreateJobInput): Promise<PrintJob> {
    if (!presets.has(input.preset)) {
      throw Object.assign(new Error("Preset tidak dikenal"), { status: 400 });
    }
    if (!Number.isInteger(input.copies) || input.copies < 1 || input.copies > 3) {
      throw Object.assign(new Error("Jumlah salinan 1 sampai 3"), { status: 400 });
    }
    const existing = this.jobs.find((job) => job.idempotencyKey === input.idempotencyKey);
    if (existing && (existing.status === "queued" || existing.status === "printing")) return existing;
    const id = randomUUID();
    const filePath = path.join(this.dataDir, `${id}.jpg`);
    await mkdir(this.dataDir, { recursive: true });
    await writeFile(filePath, input.jpeg);
    const job: PrintJob = {
      id,
      status: "queued",
      copies: input.copies,
      preset: input.preset,
      sessionId: input.sessionId,
      filePath,
      error: null,
      idempotencyKey: input.idempotencyKey,
    };
    this.jobs.push(job);
    this.printing.set(id, this.run(job));
    return job;
  }

  async reprint(id: string): Promise<PrintJob> {
    const source = this.get(id);
    if (!source) throw Object.assign(new Error("Job tidak ada"), { status: 404 });
    const jpeg = await (await import("node:fs/promises")).readFile(source.filePath);
    return this.enqueue({
      idempotencyKey: randomUUID(),
      copies: source.copies,
      preset: source.preset,
      sessionId: source.sessionId,
      jpeg,
    });
  }

  private async run(job: PrintJob) {
    job.status = "printing";
    try {
      await this.spooler.printJpeg({
        filePath: job.filePath,
        printerName: this.printerName,
        copies: job.copies,
        preset: job.preset,
      });
      job.status = "printed";
    } catch (error) {
      job.status = "failed";
      job.error = error instanceof Error ? error.message : "Gagal cetak";
    }
  }
}

export function createHandler(options: {
  stationKey: string;
  stationName: string;
  queue: JobQueue;
}) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") {
      json(res, 200, { id: "local", name: options.stationName, printer: "ready" });
      return;
    }
    if (!authorized(req, options.stationKey)) {
      json(res, 401, { error: { code: "UNAUTHENTICATED", message: "Kunci station tidak berlaku" } });
      return;
    }
    if (req.method === "GET" && url.pathname === "/jobs") {
      json(res, 200, options.queue.list());
      return;
    }
    const reprint = url.pathname.match(/^\/jobs\/([^/]+)\/reprint$/);
    if (req.method === "POST" && reprint) {
      try {
        const job = await options.queue.reprint(decodeURIComponent(reprint[1]));
        json(res, 202, { id: job.id, status: job.status });
      } catch (error) {
        json(res, statusOf(error), { error: { message: messageOf(error) } });
      }
      return;
    }
    const one = url.pathname.match(/^\/jobs\/([^/]+)$/);
    if (req.method === "GET" && one) {
      const job = options.queue.get(decodeURIComponent(one[1]));
      if (!job) {
        json(res, 404, { error: { message: "Job tidak ada" } });
        return;
      }
      json(res, 200, { status: job.status, error: job.error });
      return;
    }
    if (req.method === "POST" && url.pathname === "/jobs") {
      try {
        const idempotencyKey = req.headers["idempotency-key"];
        if (typeof idempotencyKey !== "string" || !idempotencyKey) {
          json(res, 400, { error: { message: "Idempotency-Key wajib" } });
          return;
        }
        const form = await readForm(req);
        const job = await options.queue.enqueue({
          idempotencyKey,
          copies: Number(form.fields.copies ?? "1"),
          preset: form.fields.preset ?? "4x6",
          sessionId: form.fields.sessionId ?? "",
          jpeg: form.file,
        });
        json(res, 202, { id: job.id, status: job.status });
      } catch (error) {
        json(res, statusOf(error), { error: { message: messageOf(error) } });
      }
      return;
    }
    json(res, 404, { error: { message: "Tidak ditemukan" } });
  };
}

export function startPrintStation(options: {
  port: number;
  stationKey: string;
  stationName: string;
  queue: JobQueue;
}) {
  return createServer(createHandler(options)).listen(options.port);
}

function authorized(req: IncomingMessage, stationKey: string): boolean {
  const header = req.headers.authorization ?? "";
  return header === `Bearer ${stationKey}`;
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function statusOf(error: unknown): number {
  return typeof error === "object" && error && "status" in error ? Number(error.status) : 500;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Gagal";
}

async function readForm(req: IncomingMessage): Promise<{ fields: Record<string, string>; file: Buffer }> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const raw = Buffer.concat(chunks);
  const contentType = req.headers["content-type"] ?? "";
  const rawBoundary = /boundary=([^;]+)/i.exec(contentType)?.[1]?.trim().replace(/^"|"$/g, "");
  if (!rawBoundary) throw Object.assign(new Error("Multipart wajib"), { status: 400 });
  const parts = raw.toString("latin1").split(`--${rawBoundary}`).slice(1, -1);
  const fields: Record<string, string> = {};
  let file = Buffer.alloc(0);
  for (const part of parts) {
    const splitAt = part.indexOf("\r\n\r\n");
    if (splitAt < 0) continue;
    const head = part.slice(0, splitAt);
    let body = part.slice(splitAt + 4);
    if (body.endsWith("\r\n")) body = body.slice(0, -2);
    const name = /name="([^"]+)"/.exec(head)?.[1];
    if (!name) continue;
    if (/filename=/.test(head)) file = Buffer.from(body, "latin1");
    else fields[name] = Buffer.from(body, "latin1").toString("utf8");
  }
  if (!file.length) throw Object.assign(new Error("Berkas tidak ada"), { status: 400 });
  return { fields, file };
}
