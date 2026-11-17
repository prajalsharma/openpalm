export interface PublishResult {
  /** Opaque reference stored in offers.da_ref, e.g. 'celestia:<height>/<sha256>' or null for 'none'. */
  ref: string | null;
  provider: 'none' | 'celestia';
}

export interface OfferPublisher {
  readonly name: 'none' | 'celestia';
  /** Publish raw offer bytes. Idempotent per content is acceptable but not required. */
  publish(bytes: Uint8Array): Promise<PublishResult>;
  /** Cheap configuration check for /v1/health. */
  status(): { configured: boolean; detail: string };
}
