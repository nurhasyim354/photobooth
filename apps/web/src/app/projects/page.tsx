"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Shell } from "@/components/shell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type Project = { id: string; name: string; slug: string; status: string; venue: string | null };

export default function ProjectsPage() {
  const auth = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  async function load() {
    if (!auth.token) return;
    const id = ++request.current;
    const result = await api("/projects", {}, auth.token);
    if (id === request.current && result.ok) setProjects(result.data);
  }

  useEffect(() => {
    void load();
  }, [auth.token]);

  return (
    <Shell>
      <div className="flex items-end justify-between">
        <h1 className="text-3xl font-semibold">Project</h1>
      </div>
      {(auth.user?.role === "owner" || auth.user?.role === "project_admin") && (
        <form
          className="mt-6 grid gap-3 rounded-2xl bg-white p-4 sm:grid-cols-4"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const result = await api("/projects", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: form.get("name"),
                slug: form.get("slug"),
                venue: form.get("venue") || null,
              }),
            }, auth.token);
            if (!result.ok) setError(result.data?.error?.message ?? "Gagal membuat project");
            else {
              setError(null);
              event.currentTarget.reset();
              await load();
            }
          }}
        >
          <input name="name" required placeholder="Nama acara" className="rounded-lg border px-3 py-2" />
          <input name="slug" required placeholder="slug-acara" className="rounded-lg border px-3 py-2" />
          <input name="venue" placeholder="Tempat" className="rounded-lg border px-3 py-2" />
          <button className="rounded-full bg-ink px-4 py-2 text-sm text-white">Buat</button>
        </form>
      )}
      {error ? <p className="mt-3 text-sm text-clay">{error}</p> : null}
      <ul className="mt-6 divide-y divide-stone-200 rounded-2xl bg-white">
        {projects.map((project) => (
          <li key={project.id} className="flex items-center justify-between px-4 py-3">
            <div>
              <Link href={`/projects/${project.id}`} className="font-medium">{project.name}</Link>
              <p className="text-sm text-stone-500">{project.venue ?? project.slug}</p>
            </div>
            <span className="text-xs uppercase tracking-wide text-stone-500">{project.status}</span>
          </li>
        ))}
        {projects.length === 0 ? <li className="px-4 py-6 text-sm text-stone-500">Belum ada project.</li> : null}
      </ul>
    </Shell>
  );
}
