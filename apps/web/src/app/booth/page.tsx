"use client";

import { useEffect, useRef, useState } from "react";

const RUNTIME = "http://127.0.0.1:4778";

type Phase = "idle" | "gap" | "countdown" | "capturing" | "review" | "rendering" | "ready" | "failed";

type BoothState = {
  phase: Phase;
  message: string | null;
  shotIndex: number;
  shotCount: number;
  countdownRemaining: number;
  retakesLeft: number;
  mirrorPreview: boolean;
  uploadPending: boolean;
  pendingUploads: number;
  printWarning: string | null;
  previewUrl: string | null;
  sheetUrl: string | null;
  station: { name: string; baseUrl: string } | null;
  problem: string | null;
  hasSheet: boolean;
  camera: "ready" | "missing" | "busy" | "unknown";
};

type Project = { id: string; name: string; venue: string | null };
type StationHit = { name: string; baseUrl: string };

const emptyState: BoothState = {
  phase: "idle",
  message: null,
  shotIndex: 0,
  shotCount: 0,
  countdownRemaining: 0,
  retakesLeft: 0,
  mirrorPreview: false,
  uploadPending: false,
  pendingUploads: 0,
  printWarning: null,
  previewUrl: null,
  sheetUrl: null,
  station: null,
  problem: null,
  hasSheet: false,
  camera: "unknown",
};

export default function BoothPage() {
  const [online, setOnline] = useState(true);
  const [state, setState] = useState<BoothState>(emptyState);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [operator, setOperator] = useState(false);

  useEffect(() => {
    let stopped = false;
    async function poll() {
      try {
        const response = await fetch(`${RUNTIME}/state`, { cache: "no-store" });
        if (!response.ok) throw new Error("Runtime menolak status.");
        const next = (await response.json()) as BoothState;
        if (stopped) return;
        setOnline(true);
        setState(next);
        if (next.phase === "idle" || next.phase === "ready" || next.phase === "failed") {
          const listed = await fetch(`${RUNTIME}/projects`, { cache: "no-store" });
          const body = (await listed.json().catch(() => null)) as Project[] | { error?: { message?: string } } | null;
          if (stopped) return;
          if (listed.ok && Array.isArray(body)) {
            setProjects(body);
            setProjectsError(null);
          } else {
            setProjectsError(body && "error" in body ? body.error?.message ?? "Daftar acara gagal dimuat." : "Daftar acara gagal dimuat.");
          }
        }
      } catch {
        if (!stopped) setOnline(false);
      }
    }
    void poll();
    const timer = window.setInterval(() => void poll(), 300);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, []);

  async function post(path: string, body?: unknown) {
    try {
      const response = await fetch(`${RUNTIME}${path}`, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
      setBanner(response.ok ? null : data?.error?.message ?? "Permintaan gagal.");
    } catch {
      setOnline(false);
    }
  }

  return (
    <main className="relative flex min-h-screen flex-col bg-paper px-8 py-8 text-ink">
      <header className="flex items-center justify-between">
        <p className="text-sm uppercase tracking-[0.3em] text-clay">Photobooth</p>
        {state.shotCount > 0 && state.phase !== "idle" ? (
          <p className="text-sm text-stone-500">
            Foto {Math.min(state.shotIndex + 1, state.shotCount)} / {state.shotCount}
          </p>
        ) : null}
      </header>

      {!online ? (
        <section className="flex flex-1 flex-col items-center justify-center text-center">
          <h1 className="text-4xl font-semibold">Runtime booth belum jalan</h1>
          <p className="mt-4 max-w-xl text-lg text-stone-600">
            Jalankan aplikasi mesin di Windows. Layar ini menunggu runtime lokal di mesin yang sama.
          </p>
        </section>
      ) : (
        <section className="flex flex-1 flex-col items-center justify-center">
          {state.problem ? <p className="mb-6 max-w-2xl text-center text-lg text-clay">{state.problem}</p> : null}
          {banner ? <p className="mb-6 max-w-2xl text-center text-lg text-clay">{banner}</p> : null}
          {state.camera === "missing" && (state.phase === "idle" || state.phase === "failed") ? (
            <p className="mb-6 text-center text-lg">Periksa kabel USB kamera.</p>
          ) : null}
          <GuestView state={state} projects={projects} projectsError={projectsError} onStart={(projectId) => void post("/sessions", { projectId })} onRetake={() => void post("/session/retake")} onNext={() => void post("/session/next")} onDismiss={() => void post("/session/dismiss")} onRetryUpload={() => void post("/uploads/retry")} onReprint={() => void post("/print/retry")} />
        </section>
      )}

      <OperatorHotspot onOpen={() => setOperator(true)} />
      {operator ? <OperatorPanel state={state} onClose={() => setOperator(false)} /> : null}
    </main>
  );
}

function GuestView(props: {
  state: BoothState;
  projects: Project[];
  projectsError: string | null;
  onStart: (projectId: string) => void;
  onRetake: () => void;
  onNext: () => void;
  onDismiss: () => void;
  onRetryUpload: () => void;
  onReprint: () => void;
}) {
  const { state } = props;
  if (state.phase === "countdown") {
    return <p className="text-[10rem] font-semibold leading-none">{state.countdownRemaining}</p>;
  }
  if (state.phase === "gap") {
    return <p className="text-5xl font-semibold">Bersiap</p>;
  }
  if (state.phase === "capturing") {
    return <p className="text-5xl font-semibold">{state.message ?? "Tersenyum"}</p>;
  }
  if (state.phase === "rendering") {
    return <p className="text-5xl font-semibold">Menyusun lembar</p>;
  }
  if (state.phase === "review") {
    if (!state.previewUrl) return <p className="text-5xl font-semibold">Memuat foto</p>;
    return (
      <div className="flex w-full max-w-5xl flex-col items-center">
        <img
          src={`${RUNTIME}${state.previewUrl}`}
          alt="Hasil foto"
          className="max-h-[68vh] w-auto rounded-3xl object-contain"
          style={state.mirrorPreview ? { transform: "scaleX(-1)" } : undefined}
        />
        <div className="mt-8 flex w-full max-w-xl gap-4">
          {state.retakesLeft > 0 ? (
            <button className="flex-1 rounded-full border border-ink px-6 py-5 text-2xl" onClick={props.onRetake}>
              Ulangi
            </button>
          ) : null}
          <button className="flex-1 rounded-full bg-ink px-6 py-5 text-2xl text-white" onClick={props.onNext}>
            Lanjut
          </button>
        </div>
      </div>
    );
  }
  if (state.phase === "ready" && state.sheetUrl) {
    return (
      <div className="flex w-full max-w-5xl flex-col items-center">
        <img src={`${RUNTIME}${state.sheetUrl}`} alt="Lembar jadi" className="max-h-[68vh] w-auto rounded-3xl object-contain" />
        {state.uploadPending ? (
          <div className="mt-6 max-w-2xl text-center">
            <p className="text-lg">Hasil ada di layar. Unduhan lewat QR belum bisa dibuka karena server belum menerima foto.</p>
            <button className="mt-4 rounded-full border border-ink px-6 py-3 text-lg" onClick={props.onRetryUpload}>
              Coba unggah lagi
            </button>
          </div>
        ) : null}
        {state.printWarning ? (
          <div className="mt-4 text-center">
            <p className="text-lg text-clay">{state.printWarning}</p>
            <button className="mt-4 rounded-full border border-ink px-6 py-3 text-lg" onClick={props.onReprint}>
              Kirim ulang
            </button>
          </div>
        ) : null}
        <button className="mt-8 rounded-full bg-ink px-8 py-5 text-2xl text-white" onClick={props.onDismiss}>
          Sesi baru
        </button>
      </div>
    );
  }
  if (state.phase === "failed") {
    return (
      <div className="max-w-2xl text-center">
        <h1 className="text-4xl font-semibold">Sesi berhenti</h1>
        <p className="mt-4 text-xl text-stone-600">{state.message ?? "Sesi gagal."}</p>
        <button className="mt-8 rounded-full bg-ink px-8 py-5 text-2xl text-white" onClick={props.onDismiss}>
          Kembali
        </button>
      </div>
    );
  }
  return (
    <div className="w-full max-w-3xl">
      <h1 className="text-center text-5xl font-semibold">Pilih acara</h1>
      {props.projectsError ? <p className="mt-6 text-center text-lg text-clay">{props.projectsError}</p> : null}
      {!props.projectsError && props.projects.length === 0 ? (
        <p className="mt-8 text-center text-lg text-stone-600">Belum ada acara live yang diikatkan ke mesin ini.</p>
      ) : null}
      {props.projects.length > 0 ? (
        <ul className="mt-10 space-y-4">
          {props.projects.map((project) => (
            <li key={project.id}>
              <button className="w-full rounded-3xl bg-white px-8 py-7 text-left shadow-sm" onClick={() => props.onStart(project.id)}>
                <span className="block text-3xl font-semibold">{project.name}</span>
                {project.venue ? <span className="mt-1 block text-lg text-stone-500">{project.venue}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function OperatorHotspot(props: { onOpen: () => void }) {
  const timer = useRef<number | null>(null);
  function clearHold() {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  }
  return (
    <button
      type="button"
      aria-label="Operator"
      className="fixed bottom-0 right-0 h-16 w-16"
      onPointerDown={() => {
        clearHold();
        timer.current = window.setTimeout(props.onOpen, 900);
      }}
      onPointerUp={clearHold}
      onPointerLeave={clearHold}
    >
      <span className="absolute bottom-3 right-3 h-2 w-2 rounded-full bg-stone-300" />
    </button>
  );
}

function OperatorPanel(props: { state: BoothState; onClose: () => void }) {
  const [hits, setHits] = useState<StationHit[]>([]);
  const [baseUrl, setBaseUrl] = useState(props.state.station?.baseUrl ?? "http://127.0.0.1:4780");
  const [name, setName] = useState(props.state.station?.name ?? "");
  const [stationKey, setStationKey] = useState("");
  const [note, setNote] = useState<string | null>(null);

  async function call(path: string, init?: RequestInit) {
    const response = await fetch(`${RUNTIME}${path}`, init);
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const message = data?.error?.message ?? "Gagal.";
      setNote(message);
      return null;
    }
    setNote(null);
    return data;
  }

  return (
    <div className="fixed inset-0 z-10 flex items-end justify-center bg-ink/40 p-4 sm:items-center">
      <form
        className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-3xl bg-paper p-6"
        onSubmit={(event) => {
          event.preventDefault();
          void call("/operator/station", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ baseUrl, name, stationKey }),
          });
        }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-semibold">Operator</h2>
          <button type="button" className="rounded-full border px-4 py-2" onClick={props.onClose}>
            Tutup
          </button>
        </div>
        <p className="mt-3 text-sm text-stone-600">
          Kamera: {props.state.camera}. Unggahan tertunda: {props.state.pendingUploads}.
          {props.state.station ? ` Station: ${props.state.station.name}.` : " Station belum dipilih."}
        </p>
        {note ? <p className="mt-3 text-sm text-clay">{note}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-full border px-4 py-2 text-sm"
            onClick={() => {
              void call("/operator/scan", { method: "POST" }).then((data) => {
                if (Array.isArray(data)) setHits(data as StationHit[]);
              });
            }}
          >
            Pindai station
          </button>
          <button type="button" className="rounded-full border px-4 py-2 text-sm" onClick={() => void call("/uploads/retry", { method: "POST" })}>
            Coba unggah lagi
          </button>
          <button type="button" className="rounded-full border px-4 py-2 text-sm" onClick={() => void call("/print/retry", { method: "POST" })}>
            Kirim ulang lembar terakhir
          </button>
          <button type="button" className="rounded-full border px-4 py-2 text-sm" onClick={() => void call("/session/cancel", { method: "POST" })}>
            Batalkan sesi
          </button>
        </div>
        {hits.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {hits.map((hit) => (
              <li key={hit.baseUrl}>
                <button
                  type="button"
                  className="w-full rounded-2xl bg-white px-4 py-3 text-left"
                  onClick={() => {
                    setBaseUrl(hit.baseUrl);
                    setName(hit.name);
                  }}
                >
                  {hit.name}
                  <span className="block text-sm text-stone-500">{hit.baseUrl}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <label className="mt-4 block text-sm">
          Alamat station
          <input className="mt-1 w-full rounded-xl border px-3 py-3" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} />
        </label>
        <button
          type="button"
          className="mt-3 rounded-full border px-4 py-2 text-sm"
          onClick={() => {
            void call("/operator/probe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ baseUrl }),
            }).then((data) => {
              if (data?.name) setName(String(data.name));
              if (data?.baseUrl) setBaseUrl(String(data.baseUrl));
            });
          }}
        >
          Cek alamat
        </button>
        <label className="mt-4 block text-sm">
          Nama
          <input className="mt-1 w-full rounded-xl border px-3 py-3" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="mt-4 block text-sm">
          Kunci station
          <input className="mt-1 w-full rounded-xl border px-3 py-3" type="password" value={stationKey} onChange={(event) => setStationKey(event.target.value)} autoComplete="off" />
        </label>
        <div className="mt-5 flex gap-2">
          <button className="rounded-full bg-ink px-5 py-3 text-white" type="submit">
            Simpan pilihan
          </button>
          <button
            type="button"
            className="rounded-full border px-5 py-3"
            onClick={() => {
              void call("/operator/station", { method: "DELETE" });
            }}
          >
            Hapus pilihan
          </button>
        </div>
      </form>
    </div>
  );
}
