import { createReadStream } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { once } from "node:events";
import type { SessionRuntime } from "./runtime";

export function startBoothApi(runtime: SessionRuntime, options: { port: number; allowedOrigin: string }) {
  const server = createServer((req, res) => {
    void handle(runtime, options.allowedOrigin, req, res);
  });
  server.listen(options.port, "127.0.0.1");
  return server;
}

async function handle(runtime: SessionRuntime, allowedOrigin: string, req: IncomingMessage, res: ServerResponse) {
  if (!originAllowed(req.headers.origin, allowedOrigin)) {
    json(res, 403, { error: { message: "Asal permintaan ditolak." } });
    return;
  }
  setCors(res, req.headers.origin);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  try {
    if (req.method === "GET" && url.pathname === "/health") {
      json(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && url.pathname === "/state") {
      const state = runtime.toPublic();
      json(res, 200, { ...state, camera: await runtime.cameraHealth() });
      return;
    }
    if (req.method === "GET" && url.pathname === "/projects") {
      json(res, 200, await runtime.listProjects());
      return;
    }
    if (req.method === "GET" && (url.pathname === "/media/preview" || url.pathname === "/media/sheet")) {
      const file = url.pathname.endsWith("preview") ? runtime.currentPreview() : runtime.currentSheet();
      if (!file) {
        json(res, 404, { error: { message: "Gambar belum ada." } });
        return;
      }
      res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "no-store" });
      createReadStream(file).pipe(res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/sessions") {
      const body = await readJson(req);
      await runtime.start(String(body.projectId ?? ""));
      json(res, 202, runtime.toPublic());
      return;
    }
    if (req.method === "POST" && url.pathname === "/session/retake") {
      runtime.retake();
      json(res, 202, runtime.toPublic());
      return;
    }
    if (req.method === "POST" && url.pathname === "/session/next") {
      runtime.next();
      json(res, 202, runtime.toPublic());
      return;
    }
    if (req.method === "POST" && url.pathname === "/session/cancel") {
      await runtime.cancel();
      json(res, 200, runtime.toPublic());
      return;
    }
    if (req.method === "POST" && url.pathname === "/session/dismiss") {
      runtime.dismiss();
      json(res, 200, runtime.toPublic());
      return;
    }
    if (req.method === "POST" && url.pathname === "/uploads/retry") {
      await runtime.retryUploads();
      json(res, 200, runtime.toPublic());
      return;
    }
    if (req.method === "POST" && url.pathname === "/print/retry") {
      await runtime.reprint();
      json(res, 202, runtime.toPublic());
      return;
    }
    if (req.method === "POST" && url.pathname === "/operator/scan") {
      json(res, 200, await runtime.scanStations());
      return;
    }
    if (req.method === "POST" && url.pathname === "/operator/probe") {
      const body = await readJson(req);
      json(res, 200, await runtime.probeStation(String(body.baseUrl ?? "")));
      return;
    }
    if (req.method === "POST" && url.pathname === "/operator/station") {
      const body = await readJson(req);
      runtime.saveStation({
        baseUrl: String(body.baseUrl ?? ""),
        name: String(body.name ?? ""),
        stationKey: String(body.stationKey ?? ""),
      });
      json(res, 200, runtime.toPublic());
      return;
    }
    if (req.method === "DELETE" && url.pathname === "/operator/station") {
      runtime.clearStation();
      json(res, 200, runtime.toPublic());
      return;
    }
    json(res, 404, { error: { message: "Tidak ditemukan." } });
  } catch (error) {
    json(res, 409, { error: { message: error instanceof Error ? error.message : "Gagal." } });
  }
}

function originAllowed(origin: string | undefined, boothUrl: string): boolean {
  if (!origin) return true;
  try {
    const allowed = new URL(boothUrl);
    const got = new URL(origin);
    const loopback = (host: string) => host === "localhost" || host === "127.0.0.1";
    if (loopback(got.hostname) && loopback(allowed.hostname) && got.port === allowed.port) return true;
    return got.origin === allowed.origin;
  } catch {
    return false;
  }
}

function setCors(res: ServerResponse, origin: string | undefined) {
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error("Permintaan terlalu besar."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (typeof parsed === "object" && parsed && !Array.isArray(parsed)) resolve(parsed as Record<string, unknown>);
        else reject(new Error("JSON tidak valid."));
      } catch {
        reject(new Error("JSON tidak valid."));
      }
    });
    req.on("error", reject);
  });
}

export async function listenBooth(runtime: SessionRuntime, options: { port: number; allowedOrigin: string }) {
  const server = startBoothApi(runtime, options);
  await once(server, "listening");
  return server;
}
