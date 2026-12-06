import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { JobQueue, startPrintStation, type Spooler } from "../src/server";

describe("print station", () => {
  it("menolak job tanpa kunci dan tidak memanggil spooler", async () => {
    let calls = 0;
    const spooler: Spooler = {
      async printJpeg() {
        calls += 1;
      },
    };
    const dir = await mkdtemp(path.join(os.tmpdir(), "pst-"));
    const server = startPrintStation({
      port: 0,
      stationKey: "rahasia",
      stationName: "Uji",
      queue: new JobQueue(spooler, dir, "DNP"),
    });
    await once(server, "listening");
    const port = (server.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}/jobs`, {
      method: "POST",
      headers: { "Idempotency-Key": "satu" },
    });
    expect(response.status).toBe(401);
    expect(calls).toBe(0);
    server.close();
  });

  it("idempotency saat queued tidak menggandakan job, reprint membuat job baru", async () => {
    let release: (() => void) | undefined;
    let calls = 0;
    const spooler: Spooler = {
      printJpeg: () =>
        new Promise<void>((resolve) => {
          calls += 1;
          release = resolve;
        }),
    };
    const dir = await mkdtemp(path.join(os.tmpdir(), "pst-"));
    const queue = new JobQueue(spooler, dir, "DNP");
    const server = startPrintStation({ port: 0, stationKey: "rahasia", stationName: "Uji", queue });
    await once(server, "listening");
    const port = (server.address() as AddressInfo).port;
    const body = new FormData();
    body.set("file", new Blob([Buffer.from("jpeg")]), "sheet.jpg");
    body.set("copies", "1");
    body.set("preset", "4x6");
    body.set("sessionId", "sesi-1");
    const headers = { Authorization: "Bearer rahasia", "Idempotency-Key": "sama" };
    const first = await fetch(`http://127.0.0.1:${port}/jobs`, { method: "POST", headers, body });
    const second = await fetch(`http://127.0.0.1:${port}/jobs`, { method: "POST", headers, body });
    const firstJson = await first.json();
    const secondJson = await second.json();
    expect(first.status).toBe(202);
    expect(secondJson.id).toBe(firstJson.id);
    expect(calls).toBe(1);
    release?.();
    await waitFor(async () => {
      const status = await fetch(`http://127.0.0.1:${port}/jobs/${firstJson.id}`, {
        headers: { Authorization: "Bearer rahasia" },
      });
      return (await status.json()).status === "printed";
    });
    const reprint = await fetch(`http://127.0.0.1:${port}/jobs/${firstJson.id}/reprint`, {
      method: "POST",
      headers: { Authorization: "Bearer rahasia" },
    });
    const reprintJson = await reprint.json();
    expect(reprint.status).toBe(202);
    expect(reprintJson.id).not.toBe(firstJson.id);
    release?.();
    server.close();
  });
});

async function waitFor(check: () => Promise<boolean>) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("status tidak sampai printed");
}
