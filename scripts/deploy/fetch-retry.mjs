// Preload (node --import): retry transport-level fetch failures. The wallet SDK's
// indexer client does not retry "fetch failed", so one dropped connection aborts a transaction.
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  let last;
  for (let i = 0; i < 5; i++) {
    try {
      return await real(input, init);
    } catch (e) {
      if (init?.signal?.aborted) throw e;
      last = e;
      const c = e?.cause;
      console.error(`[fetch-retry] attempt ${i + 1} failed: ${e?.message} ${c?.code ?? ''} ${c?.message ?? ''}`.slice(0, 300));
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw last;
};

// The node RPC client rethrows a missed keep-alive as an unhandled error, which would kill a
// process in the middle of a multi-minute proof. Log it and let the client reconnect.
process.on('uncaughtException', (e) => {
  if (/No response received from RPC endpoint/.test(String(e?.message))) {
    console.error(`[fetch-retry] ignored RPC keep-alive timeout: ${e.message}`);
    return;
  }
  console.error(e);
  process.exit(1);
});
