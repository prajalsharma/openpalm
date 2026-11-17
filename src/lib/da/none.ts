import type { OfferPublisher } from './types';

/** Default: no external DA. The database row is the only copy. */
export const nonePublisher: OfferPublisher = {
  name: 'none',
  async publish() {
    return { ref: null, provider: 'none' as const };
  },
  status() {
    return { configured: true, detail: 'no DA layer (OFFER_DA=none)' };
  },
};
