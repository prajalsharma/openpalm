import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Unit, simulator, API, AI and security suites. No network, no proofs.
// Devnet/Preprod suites use vitest.devnet.config.ts.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/devnet/**', 'tests/e2e/**', 'node_modules/**'],
    environment: 'node',
    testTimeout: 60_000,
  },
});
