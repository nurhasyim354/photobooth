import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { JobQueue, startPrintStation, type Spooler } from "./server";

const port = Number(process.env.PRINT_STATION_PORT ?? 4780);
const stationKey = process.env.PRINT_STATION_KEY ?? "dev-station-key";
const stationName = process.env.PRINT_STATION_NAME ?? "Meja cetak";
const printerName = process.env.PRINTER_QUEUE_NAME ?? "DNP";

const spooler: Spooler = {
  async printJpeg(input) {
    if (process.platform !== "win32") {
      throw new Error("Print Station mencetak lewat driver DNP di Windows");
    }
    const { execFile } = await import("node:child_process");
    await new Promise<void>((resolve, reject) => {
      execFile(
        "powershell",
        [
          "-NoProfile",
          "-Command",
          `Start-Process -FilePath '${input.filePath.replaceAll("'", "''")}' -Verb PrintTo -ArgumentList '${input.printerName.replaceAll("'", "''")}'`,
        ],
        (error) => (error ? reject(error) : resolve()),
      );
    });
  },
};

async function main() {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "photobooth-print-"));
  const queue = new JobQueue(spooler, dataDir, printerName);
  startPrintStation({ port, stationKey, stationName, queue });
  console.log(`Print Station ${stationName} di http://127.0.0.1:${port}`);
}

void main();
