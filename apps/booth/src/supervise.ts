import { spawn, type ChildProcess } from "node:child_process";

type Spawned = {
  kill: () => void;
  onExit: (callback: () => void) => void;
};

export function superviseCameraAgent(options: {
  url: string;
  exe?: string;
  ping?: (url: string) => Promise<boolean>;
  spawnProcess?: (exe: string) => Spawned;
  intervalMs?: number;
}) {
  const ping = options.ping ?? ((url: string) => cameraResponds(url));
  const spawnProcess = options.spawnProcess ?? spawnExe;
  const intervalMs = options.intervalMs ?? 2000;
  let stopped = false;
  let child: Spawned | null = null;
  let timer: NodeJS.Timeout | null = null;

  const tick = async () => {
    if (stopped) return;
    const alive = await ping(options.url).catch(() => false);
    if (!alive && options.exe && !child) {
      try {
        child = spawnProcess(options.exe);
        child.onExit(() => {
          child = null;
        });
      } catch {
        console.error("camera-agent gagal dijalankan");
        child = null;
      }
    }
    if (!stopped) timer = setTimeout(() => void tick(), intervalMs);
  };

  void tick();

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      if (timer) clearTimeout(timer);
      child?.kill();
      child = null;
    },
  };
}

async function cameraResponds(url: string): Promise<boolean> {
  try {
    const response = await fetch(`${url.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(800) });
    return response.ok;
  } catch {
    return false;
  }
}

function spawnExe(exe: string): Spawned {
  const child: ChildProcess = spawn(exe, [], { stdio: "ignore", windowsHide: true });
  return {
    kill: () => child.kill(),
    onExit: (callback) => child.once("exit", callback),
  };
}
