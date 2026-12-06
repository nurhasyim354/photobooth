import { API_BASE } from "@/lib/api";

export default async function PublicPhotoPage({ params }: { params: Promise<{ publicCode: string }> }) {
  const { publicCode } = await params;
  const response = await fetch(`${API_BASE}/v1/public/sessions/${publicCode}`, { cache: "no-store" });
  if (!response.ok) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6">
        <h1 className="text-2xl font-semibold">Foto tidak ditemukan</h1>
      </main>
    );
  }
  const data = await response.json();
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center px-6 py-10">
      <h1 className="text-2xl font-semibold">Foto Anda</h1>
      <img src={data.renderUrl} alt="Lembar foto" className="mt-6 w-full rounded-2xl bg-white" />
      <a href={data.renderUrl} className="mt-6 rounded-full bg-ink px-5 py-3 text-sm text-white">
        Unduh JPEG
      </a>
    </main>
  );
}
