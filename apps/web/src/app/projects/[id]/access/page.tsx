"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function AccessPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = useAuth();
  const [id, setId] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void params.then((value) => setId(value.id));
  }, [params]);

  return (
    <Shell>
      <h1 className="text-3xl font-semibold">Akses project</h1>
      <form
        className="mt-6 grid max-w-xl gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const result = await api(`/projects/${id}/grants`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: form.get("email"),
              name: form.get("name"),
              role: form.get("role"),
            }),
          }, auth.token);
          if (!result.ok) setMessage(result.data?.error?.message ?? "Gagal");
          else setMessage(result.data.resetUrl ? `Tautan sandi: ${result.data.resetUrl}` : "Akses ditambahkan");
        }}
      >
        <input name="name" required placeholder="Nama" className="rounded-lg border px-3 py-2" />
        <input name="email" type="email" required placeholder="Email" className="rounded-lg border px-3 py-2" />
        <select name="role" className="rounded-lg border bg-white px-3 py-2">
          <option value="guest">guest</option>
          <option value="client">client</option>
          <option value="booth_operator">booth operator</option>
        </select>
        <button className="w-fit rounded-full bg-ink px-4 py-2 text-sm text-white">Undang</button>
      </form>
      {message ? <p className="mt-4 max-w-xl break-all text-sm">{message}</p> : null}
    </Shell>
  );
}
