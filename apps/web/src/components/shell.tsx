"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth";

const links = [
  { href: "/projects", label: "Project" },
  { href: "/templates", label: "Template" },
  { href: "/devices", label: "Perangkat" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (auth.ready && !auth.user) router.replace("/login");
  }, [auth.ready, auth.user, router]);

  if (!auth.ready || !auth.user) return <p className="p-8 text-stone-500">Memuat…</p>;

  return (
    <div className="min-h-screen">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-clay">Photobooth</p>
            <p className="text-sm text-stone-500">{auth.user.name}</p>
          </div>
          <nav className="flex items-center gap-4 text-sm">
            {links.map((link) => (
              <Link key={link.href} href={link.href} className={pathname.startsWith(link.href) ? "font-semibold" : "text-stone-500"}>
                {link.label}
              </Link>
            ))}
            <button className="text-stone-500" onClick={() => auth.logout().then(() => router.push("/login"))}>
              Keluar
            </button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-8">{children}</main>
    </div>
  );
}
