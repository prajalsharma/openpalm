'use client';

import '@/styles/globals.css';

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh items-center justify-center bg-bg p-6 text-ink">
        <div className="max-w-md">
          <h1 className="text-2xl font-semibold">OpenPalm is having trouble</h1>
          <p className="mt-2 text-md text-ink-2">Escrowed funds are safe on chain. Reload the page in a moment.</p>
          <button type="button" onClick={reset} className="mt-6 h-10 rounded-md bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover">
            Reload
          </button>
        </div>
      </body>
    </html>
  );
}
