// Data-availability publisher for offer files (D7). The canonical copy of an
// offer is its raw transaction bytes in `offers.raw_bytes`; a DA layer is an
// additional public mirror. Selected by OFFER_DA: 'none' (default) | 'celestia'.
import { celestiaPublisher } from './celestia';
import { nonePublisher } from './none';

export type { OfferPublisher, PublishResult } from './types';
import type { OfferPublisher } from './types';

export { MN_SWAP_V1_NAMESPACE_HEX, OFFER_NAMESPACE_ID } from './namespace';

export function getOfferPublisher(env: NodeJS.ProcessEnv = process.env): OfferPublisher {
  const mode = (env.OFFER_DA ?? 'none').trim().toLowerCase();
  if (mode === 'celestia') return celestiaPublisher(env);
  return nonePublisher;
}
