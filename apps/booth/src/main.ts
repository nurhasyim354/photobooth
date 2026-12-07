import { app, BrowserWindow } from "electron";
import { loadConfig } from "./config";
import { createRuntime } from "./create-runtime";
import { startBoothApi } from "./local-api";
import { superviseCameraAgent } from "./supervise";

const runtimePort = Number(process.env.BOOTH_RUNTIME_PORT ?? 4778);

let supervisor: { stop: () => void } | null = null;
let uploadTimer: NodeJS.Timeout | null = null;

app.whenReady().then(() => {
  const loaded = loadConfig();
  if (loaded.problem) console.error(loaded.problem);
  const { runtime } = createRuntime(loaded);
  startBoothApi(runtime, { port: runtimePort, allowedOrigin: loaded.config.webBoothUrl });
  uploadTimer = setInterval(() => {
    void runtime.retryUploads();
  }, 5000);
  supervisor = superviseCameraAgent({
    url: loaded.config.cameraAgentUrl,
    exe: loaded.config.cameraAgentExe || undefined,
  });
  openKiosk(loaded.config.webBoothUrl);
});

app.on("before-quit", () => {
  if (uploadTimer) clearInterval(uploadTimer);
  supervisor?.stop();
});

app.on("window-all-closed", () => {
  app.quit();
});

function openKiosk(boothUrl: string) {
  const packaged = app.isPackaged;
  const win = new BrowserWindow({
    kiosk: packaged,
    fullscreen: packaged,
    autoHideMenuBar: true,
    backgroundColor: "#f6f3ee",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      devTools: !packaged,
    },
  });
  win.setMenuBarVisibility(false);
  if (packaged) win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  const reload = () => {
    if (!win.isDestroyed()) void win.loadURL(boothUrl);
  };
  win.webContents.on("unresponsive", reload);
  win.webContents.on("render-process-gone", reload);
  win.webContents.on("did-fail-load", (_event, _code, _description, _url, isMainFrame) => {
    if (!isMainFrame) return;
    setTimeout(reload, 3000);
  });
  void win.loadURL(boothUrl);
}
