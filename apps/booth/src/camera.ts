export type CameraHealth = "ready" | "missing" | "busy";

const cameraCodes = ["CAMERA_NOT_FOUND", "CAMERA_BUSY", "CAPTURE_TIMEOUT", "FOCUS_FAILED"] as const;
export type CameraFailure = (typeof cameraCodes)[number];

export class CameraError extends Error {
  constructor(readonly code: CameraFailure) {
    super(code);
  }
}

export interface CameraClient {
  health(): Promise<CameraHealth>;
  capture(): Promise<Buffer>;
}

export function createCameraClient(baseUrl: string, fetchImpl: typeof fetch = fetch): CameraClient {
  const root = baseUrl.replace(/\/$/, "");
  return {
    async health() {
      try {
        const response = await fetchImpl(`${root}/health`, { signal: AbortSignal.timeout(1500) });
        if (!response.ok) return "missing";
        const body = (await response.json()) as { camera?: string };
        if (body.camera === "ready" || body.camera === "busy" || body.camera === "missing") return body.camera;
        return "missing";
      } catch {
        return "missing";
      }
    },
    async capture() {
      let response: Response;
      try {
        response = await fetchImpl(`${root}/capture`, { method: "POST", signal: AbortSignal.timeout(8000) });
      } catch {
        throw new CameraError("CAPTURE_TIMEOUT");
      }
      if (response.status === 409) throw new CameraError("CAMERA_BUSY");
      if (response.status === 404) throw new CameraError("CAMERA_NOT_FOUND");
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
        const code = body?.error?.code;
        if (code === "CAMERA_NOT_FOUND" || code === "CAMERA_BUSY" || code === "CAPTURE_TIMEOUT" || code === "FOCUS_FAILED") {
          throw new CameraError(code);
        }
        throw new CameraError("CAPTURE_TIMEOUT");
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new CameraError("CAPTURE_TIMEOUT");
      return bytes;
    },
  };
}
