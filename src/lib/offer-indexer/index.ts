// Offer service entry points for routes and the indexer job.
import type { SupabaseClient } from '@supabase/supabase-js';
import { createLiveness, type LivenessSource } from './liveness';
import { OfferStore } from './store';

export { OfferStore } from './store';
export { createLiveness } from './liveness';
export type { LivenessSource } from './liveness';

let override: ((admin: SupabaseClient, store: OfferStore) => LivenessSource) | null = null;

/** Tests: inject a liveness source. `null` restores the indexer-backed one. */
export function setLivenessFactory(f: ((admin: SupabaseClient, store: OfferStore) => LivenessSource) | null): void {
  override = f;
}

export function offerService(admin: SupabaseClient): { store: OfferStore; live: LivenessSource } {
  const store = new OfferStore(admin);
  const live = override ? override(admin, store) : createLiveness(store);
  return { store, live };
}
