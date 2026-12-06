"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type SessionCard = {
  id: string;
  publicCode: string;
  hiddenAt: string | null;
  thumbUrl: string | null;
  renderUrl: string | null;
};

export default function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = useAuth();
  const [id, setId] = useState("");
  const [project, setProject] = useState<any>(null);
  const [templates, setTemplates] = useState<any[]>([]);
  const [sessions, setSessions] = useState<SessionCard[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void params.then((value) => setId(value.id));
  }, [params]);

  useEffect(() => {
    if (!auth.token || !id) return;
    void api(`/projects/${id}`, {}, auth.token).then((result) => setProject(result.ok ? result.data : null));
    void api("/templates", {}, auth.token).then((result) => setTemplates(result.ok ? result.data : []));
    const hidden = auth.user?.role === "owner" || auth.user?.role === "project_admin" ? "?includeHidden=1" : "";
    void api(`/projects/${id}/sessions${hidden}`, {}, auth.token).then((result) => setSessions(result.ok ? result.data : []));
  }, [auth.token, auth.user?.role, id]);

  if (!project) {
    return <Shell><p>Project tidak ditemukan.</p></Shell>;
  }

  return (
    <Shell>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">{project.name}</h1>
          <p className="text-sm text-stone-500">{project.status}</p>
        </div>
        <Link href={`/projects/${id}/access`} className="text-sm text-clay">Akses</Link>
      </div>
      {(auth.user?.role === "owner" || auth.user?.role === "project_admin") && (
        <form
          className="mt-6 flex flex-wrap gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const result = await api(`/projects/${id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                status: form.get("status"),
                templateVersionId: form.get("templateVersionId") || null,
              }),
            }, auth.token);
            setMessage(result.ok ? "Tersimpan" : result.data?.error?.message ?? "Gagal");
            if (result.ok) setProject(result.data);
          }}
        >
          <select name="status" defaultValue={project.status} className="rounded-lg border bg-white px-3 py-2">
            <option value="draft">draft</option>
            <option value="live">live</option>
            <option value="closed">closed</option>
            <option value="archived">archived</option>
          </select>
          <select name="templateVersionId" defaultValue={project.templateVersionId ?? ""} className="rounded-lg border bg-white px-3 py-2">
            <option value="">Tanpa template</option>
            {templates.map((template) => (
              <option key={template.id} value={template.currentVersion?.id ?? ""}>
                {template.name}
              </option>
            ))}
          </select>
          <button className="rounded-full bg-ink px-4 py-2 text-sm text-white">Simpan</button>
        </form>
      )}
      {message ? <p className="mt-3 text-sm">{message}</p> : null}
      <h2 className="mt-10 text-xl font-semibold">Galeri</h2>
      <ul className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3">
        {sessions.map((session) => (
          <li key={session.id} className="rounded-2xl bg-white p-3">
            {session.thumbUrl ? <img src={session.thumbUrl} alt="" className="aspect-[2/3] w-full rounded-xl object-cover" /> : null}
            {session.hiddenAt ? <p className="mt-2 text-xs uppercase text-clay">Tersembunyi</p> : null}
            <a className="mt-2 block text-sm text-clay" href={`/s/${session.publicCode}`}>Halaman unduh</a>
          </li>
        ))}
      </ul>
      {sessions.length === 0 ? <p className="mt-4 text-sm text-stone-500">Belum ada sesi selesai.</p> : null}
    </Shell>
  );
}
