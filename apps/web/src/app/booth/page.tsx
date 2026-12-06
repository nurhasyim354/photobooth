export default function BoothPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <p className="text-xs uppercase tracking-widest text-clay">Mesin booth</p>
      <h1 className="mt-3 text-4xl font-semibold">Layar kiosk</h1>
      <p className="mt-4 max-w-xl text-stone-600">
        Aplikasi ini dibuka Electron di mesin Windows. Kamera Canon lewat EDSDK, dan cetak dikirim ke Print Station di jaringan yang sama.
      </p>
    </main>
  );
}
