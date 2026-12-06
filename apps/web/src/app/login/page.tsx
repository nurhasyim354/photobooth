"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/lib/auth";

export default function LoginPage() {
  const auth = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <h1 className="text-3xl font-semibold">Masuk</h1>
      <form
        className="mt-8 space-y-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const message = await auth.login(String(form.get("email")), String(form.get("password")));
          if (message) setError(message);
          else router.push("/projects");
        }}
      >
        <label className="block text-sm">
          Email
          <input name="email" type="email" required className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2" />
        </label>
        <label className="block text-sm">
          Sandi
          <input name="password" type="password" required className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2" />
        </label>
        {error ? <p className="text-sm text-clay">{error}</p> : null}
        <button className="rounded-full bg-ink px-5 py-2 text-sm text-white">Masuk</button>
      </form>
    </main>
  );
}
