"use client";

import { useState } from "react";
import { api } from "@/lib/api";

export default function ResetPasswordPage() {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <h1 className="text-3xl font-semibold">Atur sandi</h1>
      <form
        className="mt-8 space-y-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const token = new URLSearchParams(window.location.search).get("token") ?? "";
          const password = String(new FormData(event.currentTarget).get("password"));
          const result = await api("/auth/password-reset", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token, password }),
          });
          setMessage(result.ok ? "Sandi tersimpan. Silakan masuk." : result.data?.error?.message ?? "Gagal");
        }}
      >
        <label className="block text-sm">
          Sandi baru, minimal 10 karakter
          <input name="password" type="password" minLength={10} required className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2" />
        </label>
        {message ? <p className="text-sm">{message}</p> : null}
        <button className="rounded-full bg-ink px-5 py-2 text-sm text-white">Simpan</button>
      </form>
    </main>
  );
}
