import type { NextConfig } from 'next';

// Owned by Agent 1 (Midnight) — WASM / polyfill config for the chain adapter goes here.
// NEXT_DIST_DIR lets parallel agents run their own dev servers without sharing .next/.
const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  reactStrictMode: true,
};

export default nextConfig;
