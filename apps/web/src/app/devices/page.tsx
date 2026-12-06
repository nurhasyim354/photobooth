"use client";

import { useEffect, useRef, useState } from "react";
import { Shell } from "@/components/shell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function DevicesPage() {
  const auth = useAuth();
  const [devices, setDevices] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const request = useRef(0);

  async function load() {
    if (!auth.token) return;
    const id = ++request.current;
    const [deviceResult, projectResult] = await Promise.all([
      api("/devices", {}, auth.token),
      api("/projects", {}, auth.token),
    ]);
    if (id !== request.current) return;
    if (deviceResult.ok) setDevices(deviceResult.data);
    if (projectResult.ok) setProjects(projectResult.data);
  }

  useEffect(() => {
    void load();
  }, [auth.token]);

  return (
    <Shell>
      <h1 className="text-3xl font-semibold">Perangkat booth</h1>
      <form
        className="mt-6 flex gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          const name = String(new FormData(event.currentTarget).get("name"));
          const result = await api("/devices", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
          }, auth.token);
          if (result.ok) {
            setApiKey(result.data.apiKey);
            await load();
          }
        }}
      >
        <input name="name" required placeholder="Nama mesin" className="rounded-lg border px-3 py-2" />
        <button className="rounded-full bg-ink px-4 py-2 text-sm text-white">Daftarkan</button>
      </form>
      {apiKey ? <p className="mt-4 break-all rounded-xl bg-white p-4 text-sm">Kunci perangkat, simpan sekali: {apiKey}</p> : null}
      <ul className="mt-6 space-y-4">
        {devices.map((device) => (
          <li key={device.id} className="rounded-2xl bg-white p-4">
            <p className="font-medium">{device.name}</p>
            <p className="text-sm text-stone-500">{device.status}</p>
            <form
              className="mt-3 flex gap-2"
              onSubmit={async (event) => {
                event.preventDefault();
                const projectId = String(new FormData(event.currentTarget).get("projectId"));
                await api(`/devices/${device.id}/projects`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ projectId }),
                }, auth.token);
                await load();
              }}
            >
              <select name="projectId" className="rounded-lg border bg-white px-3 py-2">
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>{project.name}</option>
                ))}
              </select>
              <button className="rounded-full border px-3 py-2 text-sm">Ikatkan</button>
            </form>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
