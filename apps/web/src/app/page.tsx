import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-6">
      <p className="text-xs uppercase tracking-widest text-clay">Photobooth</p>
      <h1 className="mt-2 text-4xl font-semibold">Acara, lembar foto, dan unduhan QR.</h1>
      <p className="mt-4 text-stone-600">
        Kelola project dan template dari sini. Mesin booth memotret lewat kamera Canon. Cetak dikirim ke Print Station di jaringan yang sama.
      </p>
      <Link href="/login" className="mt-8 inline-flex w-fit rounded-full bg-ink px-5 py-3 text-sm text-white">
        Masuk
      </Link>
    </main>
  );
}
