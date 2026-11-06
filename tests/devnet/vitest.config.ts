// Devnet / Preprod acceptance suite (real node, indexer, proof server, wallets).
//   MIDNIGHT_NETWORK=local npx vitest run --config tests/devnet/vitest.config.ts
// Needs: npm run compile:contracts (with keys) and npm run env:up (Docker).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const isRemote = (process.env.MIDNIGHT_NETWORK ?? 'local') !== 'local';

export default defineConfig({
  root,
  resolve: { alias: { '@': path.resolve(root, 'src') } },
  test: {
    include: ['tests/devnet/**/*.test.ts'],
    environment: 'node',
    testTimeout: 15 * 60_000,
    hookTimeout: isRemote ? 150 * 60_000 : 20 * 60_000,
    sequence: { concurrent: false },
    fileParallelism: false,
    disableConsoleIntercept: true,
  },
});
