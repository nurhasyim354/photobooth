import { loadConfig } from "./config";
import { createRuntime } from "./create-runtime";
import { startBoothApi } from "./local-api";

const loaded = loadConfig();
if (loaded.problem) console.error(loaded.problem);
const { runtime } = createRuntime(loaded);
const port = Number(process.env.BOOTH_RUNTIME_PORT ?? 4778);
startBoothApi(runtime, { port, allowedOrigin: loaded.config.webBoothUrl });
setInterval(() => {
  void runtime.retryUploads();
}, 5000);
console.log(`Runtime booth di http://127.0.0.1:${port}`);
