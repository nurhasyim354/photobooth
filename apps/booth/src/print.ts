import { httpOrigin, type PrintStationConfig } from "./config";

export type PrintRequest = {
  station: PrintStationConfig;
  jpeg: Buffer;
  sessionId: string;
  preset: string;
  copies: number;
  idempotencyKey: string;
};

export async function sendSheet(job: PrintRequest, fetchImpl: typeof fetch = fetch) {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(job.jpeg)], { type: "image/jpeg" }), "sheet.jpg");
  form.append("copies", String(job.copies));
  form.append("preset", job.preset);
  form.append("sessionId", job.sessionId);
  let response: Response;
  try {
    response = await fetchImpl(`${job.station.baseUrl.replace(/\/$/, "")}/jobs`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${job.station.stationKey}`,
        "Idempotency-Key": job.idempotencyKey,
      },
      body: form,
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new Error("Print Station tidak terjangkau.");
  }
  if (!response.ok) throw new Error("Print Station menolak lembar.");
}

export async function probeStation(baseUrl: string, fetchImpl: typeof fetch = fetch) {
  const origin = httpOrigin(baseUrl);
  let response: Response;
  try {
    response = await fetchImpl(`${origin}/health`, { signal: AbortSignal.timeout(2000) });
  } catch {
    throw new Error("Print Station tidak menjawab.");
  }
  if (!response.ok) throw new Error("Print Station tidak menjawab.");
  const body = (await response.json().catch(() => null)) as { name?: string; printer?: string } | null;
  return {
    baseUrl: origin,
    name: body?.name?.trim() || "Print Station",
    printer: body?.printer ?? "unknown",
  };
}
