'use client';
// Dev-only: proves the chain adapter + ledger WASM bundle in the browser.
// Owned by Agent 1. Returns 404 in production.
import dynamic from 'next/dynamic';
import { notFound } from 'next/navigation';

const ChainCheck = dynamic(() => import('@/lib/chain/dev-check'), { ssr: false });

export default function ChainCheckPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <ChainCheck />;
}
