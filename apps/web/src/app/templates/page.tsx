"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { layoutForPreset } from "@photobooth/template-schema";
import { Shell } from "@/components/shell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function TemplatesPage() {
  const auth = useAuth();
  const [templates, setTemplates] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  async function load() {
    if (!auth.token) return;
    const id = ++request.current;
    const result = await api("/templates", {}, auth.token);
    if (id === request.current && result.ok) setTemplates(result.data);
  }

  useEffect(() => {
    void load();
  }, [auth.token]);

  return (
    <Shell>
      <h1 className="text-3xl font-semibold">Template</h1>
      <form
        className="mt-6 flex flex-wrap gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const name = String(form.get("name"));
          const preset = String(form.get("preset")) as "2x6" | "4x6" | "6x4";
          const shotCount = Number(form.get("shotCount"));
          const result = await api("/templates", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, definition: layoutForPreset(name, preset, shotCount) }),
          }, auth.token);
          if (!result.ok) setError(result.data?.error?.message ?? "Gagal");
          else {
            setError(null);
            await load();
          }
        }}
      >
        <input name="name" required placeholder="Nama template" className="rounded-lg border px-3 py-2" />
        <select name="preset" className="rounded-lg border bg-white px-3 py-2">
          <option value="4x6">4x6</option>
          <option value="2x6">2x6</option>
          <option value="6x4">6x4</option>
        </select>
        <select name="shotCount" className="rounded-lg border bg-white px-3 py-2">
          <option value="1">1 foto</option>
          <option value="2">2 foto</option>
          <option value="3">3 foto</option>
          <option value="4">4 foto</option>
        </select>
        <button className="rounded-full bg-ink px-4 py-2 text-sm text-white">Buat</button>
      </form>
      {error ? <p className="mt-3 text-sm text-clay">{error}</p> : null}
      <ul className="mt-6 divide-y rounded-2xl bg-white">
        {templates.map((template) => (
          <li key={template.id} className="px-4 py-3">
            <Link href={`/templates/${template.id}`} className="font-medium">{template.name}</Link>
            <p className="text-sm text-stone-500">versi {template.currentVersion?.version ?? "-"}</p>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
