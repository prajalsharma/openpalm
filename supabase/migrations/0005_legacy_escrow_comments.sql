-- OpenPalm 2.0 — mark escrow-v1 columns/tables as legacy (comments only; no
-- structural change, no data loss). The escrow model lives on at git tag
-- `escrow-v1`; these columns stay nullable so old rows remain valid and the
-- `/api/campaigns/[id]/deployment` route keeps working for that tag.

comment on column public.campaigns.contract_address is 'LEGACY escrow-v1: per-campaign CampaignEscrow address. 2.0 campaigns use registry_address + allocation_color.';
comment on column public.campaigns.deploy_tx_hash is 'LEGACY escrow-v1: CampaignEscrow deploy tx. 2.0: campaign_registered_tx.';
comment on column public.campaigns.token_color is 'LEGACY escrow-v1: escrow token colour. 2.0: funding_color (tUSD) and allocation_color (campaign token).';
comment on column public.campaigns.review_deadline is 'LEGACY escrow-v1: expireCampaign window. 2.0 attestations have no custody deadline.';
comment on column public.milestones.beneficiary_key is 'LEGACY escrow-v1: milestone payout key. 2.0 milestones are attestation subjects only (no custody).';
comment on column public.milestones.beneficiary_profile_id is 'LEGACY escrow-v1: milestone payout profile. 2.0: informational only.';
comment on column public.transactions.circuit_name is 'LEGACY escrow-v1 circuit names. 2.0 registry calls are recorded in settlement_batches / attestations.';
comment on table public.indexer_cursors is 'LEGACY escrow-v1: per-contract action cursor. 2.0 offer monitor cursors live in offer_indexer_cursors.';

comment on column public.campaigns.funding_color is '2.0: raw token type of the funding asset (tUSD) the registry accepts for this campaign.';
comment on column public.campaigns.allocation_color is '2.0: rawTokenType(campaignDomain(chain_campaign_id), registry_address); offers are associated to a campaign ONLY by wanting this colour.';
comment on column public.campaigns.price_num is '2.0: funding base units per allocation unit, numerator.';
comment on column public.campaigns.price_den is '2.0: funding base units per allocation unit, denominator.';
comment on column public.campaigns.target_funding is '2.0: lock point in funding base units (null → target_amount).';
comment on column public.campaigns.self_serve_threshold is '2.0: below this settled total only the operator/organizer may settle.';
comment on column public.campaigns.registry_address is '2.0: shared OpenPalmRegistry contract address this campaign is registered on.';
comment on column public.campaigns.campaign_registered_tx is '2.0: registerCampaign tx hash, verified by reading the registry back.';
comment on table public.offers is '2.0: MIP-0006 offer discovery rows; offer_id = sha256(raw tx bytes); gives/wants derived from deltas, never from maker metadata.';
comment on table public.offer_inputs is '2.0: shielded input nullifiers of each offer; a nullifier seen on chain kills every offer that cites it.';
comment on table public.settlement_batches is '2.0: settle(campaignId, totalAlloc, totalPay) batches; CONFIRMED only with an indexer-seen tx.';
comment on table public.settlements is '2.0: one row per settled offer (unique offer_id → an offer settles at most once).';
comment on table public.attestations is '2.0: 2-of-3 reviewer attestations read from the registry; accountability, not custody.';
comment on table public.spent_nullifiers is '2.0: mirror of zswapInput ledger events (permanent).';
comment on table public.known_roots is '2.0: zswap Merkle roots seen in finalized transactions, for root-recency expiry.';
