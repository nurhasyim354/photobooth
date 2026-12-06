"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { API_BASE, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function TemplateDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = useAuth();
  const [id, setId] = useState("");
  const [template, setTemplate] = useState<any>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void params.then((value) => setId(value.id));
  }, [params]);

  useEffect(() => {
    if (!auth.token || !id) return;
    void api(`/templates/${id}`, {}, auth.token).then((result) => {
      if (result.ok) setTemplate(result.data);
    });
  }, [auth.token, id]);

  const versionId = template?.currentVersion?.id as string | undefined;

  return (
    <Shell>
      <h1 className="text-3xl font-semibold">{template?.name ?? "Template"}</h1>
      {versionId ? (
        <div className="mt-6 flex flex-wrap gap-3">
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              const file = new FormData(event.currentTarget).get("file");
              const body = new FormData();
              body.set("file", file as Blob);
              const result = await api(`/template-versions/${versionId}/overlay`, { method: "POST", body }, auth.token);
              setMessage(result.ok ? "Overlay tersimpan" : result.data?.error?.message ?? "Gagal");
            }}
          >
            <input name="file" type="file" accept="image/png" required />
            <button className="ml-2 rounded-full bg-ink px-4 py-2 text-sm text-white">Unggah overlay</button>
          </form>
          <button
            className="rounded-full border border-ink px-4 py-2 text-sm"
            onClick={async () => {
              const result = await api(`/template-versions/${versionId}/preview`, { method: "POST" }, auth.token);
              if (!result.ok) setMessage(result.data?.error?.message ?? "Gagal pratinjau");
              else setPreviewUrl(result.data.previewUrl);
            }}
          >
            Buat pratinjau
          </button>
        </div>
      ) : null}
      {message ? <p className="mt-3 text-sm">{message}</p> : null}
      {previewUrl ? <img src={previewUrl} alt="Pratinjau template" className="mt-6 max-h-[720px] rounded-2xl bg-white" /> : null}
      <p className="mt-6 text-xs text-stone-500">API {API_BASE}</p>
    </Shell>
  );
}
