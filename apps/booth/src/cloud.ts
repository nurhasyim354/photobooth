import { readFile } from "node:fs/promises";
import type { TemplateDefinition } from "@photobooth/template-schema";

export type BoundProject = { id: string; name: string; venue: string | null };

export type OpenedSession = {
  session: { id: string; publicCode: string; shotCount: number };
  snapshot: TemplateDefinition;
  downloadUrl: string;
  countdownSeconds?: number;
  allowRetake?: boolean;
  assets?: { overlayUrl: string | null; backgroundUrl: string | null };
};

export class CloudError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface CloudClient {
  listProjects(): Promise<BoundProject[]>;
  openSession(projectId: string): Promise<OpenedSession>;
  uploadCapture(sessionId: string, shotIndex: number, attempt: number, jpeg: Buffer): Promise<void>;
  uploadRender(sessionId: string, jpeg: Buffer): Promise<void>;
  fail(sessionId: string, failureCode: string): Promise<void>;
  cancel(sessionId: string): Promise<void>;
}

export function createCloudClient(apiBaseUrl: string, deviceApiKey: string, fetchImpl: typeof fetch = fetch): CloudClient {
  const root = apiBaseUrl.replace(/\/$/, "");

  async function send(path: string, init: RequestInit = {}) {
    if (!deviceApiKey) throw new CloudError("UNAUTHENTICATED", "Kunci perangkat masih kosong.");
    let response: Response;
    try {
      const headers = new Headers(init.headers);
      headers.set("Authorization", `Bearer ${deviceApiKey}`);
      response = await fetchImpl(`${root}/v1${path}`, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(20000) });
    } catch {
      throw new CloudError("OFFLINE", "Tidak tersambung ke server.");
    }
    const body = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    if (!response.ok) {
      throw new CloudError(body?.error?.code ?? "VALIDATION", body?.error?.message ?? "Server menolak permintaan.");
    }
    return body;
  }

  return {
    async listProjects() {
      const body = (await send("/booth/projects")) as BoundProject[] | null;
      return Array.isArray(body) ? body : [];
    },
    async openSession(projectId) {
      const body = (await send("/booth/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      })) as OpenedSession | null;
      if (!body?.session?.id || !body.downloadUrl || !body.snapshot) {
        throw new CloudError("VALIDATION", "Jawaban sesi tidak lengkap.");
      }
      return body;
    },
    async uploadCapture(sessionId, shotIndex, attempt, jpeg) {
      const form = new FormData();
      form.append("shotIndex", String(shotIndex));
      form.append("attempt", String(attempt));
      form.append("file", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "shot.jpg");
      await send(`/booth/sessions/${sessionId}/captures`, { method: "POST", body: form });
    },
    async uploadRender(sessionId, jpeg) {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "sheet.jpg");
      await send(`/booth/sessions/${sessionId}/render-file`, { method: "PUT", body: form });
    },
    async fail(sessionId, failureCode) {
      await send(`/booth/sessions/${sessionId}/fail`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ failureCode }),
      });
    },
    async cancel(sessionId) {
      await send(`/booth/sessions/${sessionId}/cancel`, { method: "POST" });
    },
  };
}

export async function uploadQueuedFile(
  cloud: CloudClient,
  row: { kind: "capture" | "render"; filePath: string; sessionId: string; shotIndex: number | null; attempt: number | null },
) {
  const jpeg = await readFile(row.filePath);
  if (row.kind === "capture") {
    if (row.shotIndex == null || row.attempt == null) throw new CloudError("VALIDATION", "Antrian foto tidak lengkap.");
    await cloud.uploadCapture(row.sessionId, row.shotIndex, row.attempt, jpeg);
    return;
  }
  await cloud.uploadRender(row.sessionId, jpeg);
}
