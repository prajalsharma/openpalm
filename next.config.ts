import path from 'node:path';
import type { NextConfig } from 'next';

// Owned by Agent 1 (Midnight).
//
// The chain adapter (src/lib/chain) runs Midnight's ledger / onchain-runtime
// WebAssembly in the browser. Their browser entry points import the .wasm as
// an ES module and rely on top-level await, and parts of the SDK reach for
// Node's Buffer / process. Same three needs as the official Vite UIs in
// ~/midnight-examples (vite-plugin-wasm + top-level-await + node polyfills),
// expressed for webpack.
//
// On the server, the Midnight packages stay external: Node loads their own
// `node` entry points (which read the .wasm from disk) instead of a bundle.
//
// NEXT_DIST_DIR lets parallel agents run their own dev servers without sharing .next/.

const MIDNIGHT_SERVER_EXTERNALS = [
  '@midnight-ntwrk/compact-runtime',
  '@midnight-ntwrk/compact-js',
  '@midnight-ntwrk/ledger-v8',
  '@midnight-ntwrk/onchain-runtime-v3',
  '@midnight-ntwrk/zkir-v2',
  '@midnight-ntwrk/platform-js',
  '@midnight-ntwrk/midnight-js-protocol',
  '@midnight-ntwrk/midnight-js-contracts',
  '@midnight-ntwrk/midnight-js-types',
  '@midnight-ntwrk/midnight-js-utils',
  '@midnight-ntwrk/midnight-js-network-id',
  '@midnight-ntwrk/midnight-js-indexer-public-data-provider',
  '@midnight-ntwrk/midnight-js-fetch-zk-config-provider',
  '@midnight-ntwrk/midnight-js-http-client-proof-provider',
  '@midnight-ntwrk/midnight-js-dapp-connector-proof-provider',
  '@midnight-ntwrk/midnight-js-level-private-state-provider',
  '@midnight-ntwrk/midnight-js-node-zk-config-provider',
  '@midnight-ntwrk/wallet-sdk',
  // Ledger 9 stack (published under the @midnightntwrk scope). Their node entry points read .wasm from disk.
  '@midnightntwrk/dapp-connector-api',
  '@midnightntwrk/ledger-v8',
  '@midnightntwrk/ledger-v9',
  '@midnightntwrk/onchain-runtime-v4',
  '@midnightntwrk/wallet-sdk',
  '@midnightntwrk/wallet-sdk-abstractions',
  '@midnightntwrk/wallet-sdk-address-format',
  '@midnightntwrk/wallet-sdk-capabilities',
  '@midnightntwrk/wallet-sdk-dust-wallet',
  '@midnightntwrk/wallet-sdk-facade',
  '@midnightntwrk/wallet-sdk-hd',
  '@midnightntwrk/wallet-sdk-indexer-client',
  '@midnightntwrk/wallet-sdk-node-client',
  '@midnightntwrk/wallet-sdk-prover-client',
  '@midnightntwrk/wallet-sdk-runtime',
  '@midnightntwrk/wallet-sdk-shielded',
  '@midnightntwrk/wallet-sdk-unshielded-wallet',
  '@midnightntwrk/wallet-sdk-utilities',
  '@midnightntwrk/zkir-v2',
  '@midnightntwrk/zkir-v3',
  '@midnight-ntwrk/testkit-js',
  'isomorphic-ws',
  'ws',
];

const PRIVY_UNUSED_MODULES = ['@stripe/crypto', '@solana-program/system', '@solana-program/token', '@farcaster/mini-app-solana'];

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  reactStrictMode: true,
  serverExternalPackages: MIDNIGHT_SERVER_EXTERNALS,
  // The demonstration campaigns were first published under demo-* slugs; keep those links working.
  async redirects() {
    return ['nepal-trishuli-footbridge', 'bhutan-haa-shelter-water', 'aceh-clean-water'].flatMap((slug) => [
      { source: `/campaign/demo-${slug}`, destination: `/campaign/${slug}`, permanent: true },
      { source: `/campaign/demo-${slug}/:path*`, destination: `/campaign/${slug}/:path*`, permanent: true },
      { source: `/dashboard/campaign/demo-${slug}`, destination: `/dashboard/campaign/${slug}`, permanent: true },
    ]);
  },
  webpack: (config, { isServer, webpack }) => {
    config.experiments = {
      ...config.experiments,
      asyncWebAssembly: true,
      topLevelAwait: true,
      layers: true,
    };
    // Privy (sign-in only; a lazy chunk) statically references its fiat on-ramp and Solana
    // funding screens. We use neither (no embedded wallets, no funding), and their optional
    // peers resolve to incompatible versions, so they are stubbed out of both bundles.
    config.resolve = config.resolve ?? {};
    config.resolve.alias = { ...(config.resolve.alias ?? {}), ...Object.fromEntries(PRIVY_UNUSED_MODULES.map((m) => [m, false])) };
    if (!isServer) {
      config.resolve.alias = {
        ...(config.resolve.alias ?? {}),
        // Named `WebSocket` export the indexer provider needs (see the shim).
        'isomorphic-ws$': path.resolve(process.cwd(), 'src/lib/midnight/browser/isomorphic-ws.js'),
      };
      config.resolve.fallback = {
        ...(config.resolve.fallback ?? {}),
        buffer: 'buffer/',
        process: 'process/browser',
        fs: false,
        path: false,
        url: false,
        os: false,
        crypto: false,
        stream: false,
        net: false,
        tls: false,
        child_process: false,
        worker_threads: false,
      };
      config.plugins.push(
        new webpack.ProvidePlugin({
          Buffer: ['buffer', 'Buffer'],
          process: 'process/browser',
        }),
      );
      // Evergreen browsers support async/await (asyncWebAssembly emits it).
      config.output.environment = { ...(config.output.environment ?? {}), asyncFunction: true };
      // The WASM modules are large and content-hashed; emit them as static assets.
      config.output.webassemblyModuleFilename = 'static/wasm/[modulehash].wasm';
    } else {
      config.output.webassemblyModuleFilename = '../static/wasm/[modulehash].wasm';
    }
    return config;
  },
};

export default nextConfig;
