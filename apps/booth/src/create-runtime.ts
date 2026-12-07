import { mkdirSync } from "node:fs";
import path from "node:path";
import { createCameraClient } from "./camera";
import { createCloudClient, uploadQueuedFile } from "./cloud";
import { saveConfig, type BoothConfig, type LoadedConfig, type PrintStationConfig } from "./config";
import { discoverPrintStations } from "./discover";
import { sendSheet } from "./print";
import { UploadQueue } from "./queue";
import { SessionRuntime } from "./runtime";

export function createRuntime(loaded: LoadedConfig) {
  mkdirSync(loaded.dataDir, { recursive: true });
  const config: BoothConfig = { ...loaded.config };
  const camera = createCameraClient(config.cameraAgentUrl);
  const cloud = createCloudClient(config.apiBaseUrl, config.deviceApiKey);
  const queue = new UploadQueue(path.join(loaded.dataDir, "queue.sqlite"), (row) =>
    uploadQueuedFile(cloud, {
      kind: row.kind,
      filePath: row.file_path,
      sessionId: row.session_id,
      shotIndex: row.shot_index,
      attempt: row.attempt,
    }),
  );
  const runtime = new SessionRuntime({
    dataDir: loaded.dataDir,
    problem: loaded.problem,
    camera,
    cloud,
    queue,
    discover: () => discoverPrintStations(),
    print: (job) => sendSheet(job),
    station: config.printStation,
    persistStation: (station: PrintStationConfig | null) => {
      config.printStation = station;
      saveConfig(loaded.configPath, config);
    },
  });
  return { runtime, queue };
}
