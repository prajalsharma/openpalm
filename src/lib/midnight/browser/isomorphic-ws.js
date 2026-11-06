// Browser stand-in for the `isomorphic-ws` package (aliased in next.config.ts).
// midnight-js-indexer-public-data-provider does `import * as ws from 'isomorphic-ws'`
// and reads `ws.WebSocket`; the real browser build only has a default export,
// which webpack rejects as a missing named export. Both point at the browser's
// own WebSocket here.
const WS = typeof globalThis !== 'undefined' ? globalThis.WebSocket : undefined;
export default WS;
export { WS as WebSocket };
