// Offer status machine: every allowed / forbidden transition, and the evidence
// rules (LIVE only with full evidence; fail closed when the chain is unknown).
import { describe, expect, it } from 'vitest';
import {
  OFFER_STATUSES,
  TERMINAL_STATUSES,
  TRANSITIONS,
  assertTransition,
  canTransition,
  decide,
  pathTo,
  type OfferEvidence,
} from '@/lib/offer-indexer/state-machine';
import type { OfferStatus } from '@/types/offers';

// The table as specified (docs: report "state-machine table"). Any drift in the code fails here.
const EXPECTED: Record<OfferStatus, OfferStatus[]> = {
  RECEIVED: ['DECODING', 'INVALID', 'REJECTED'],
  DECODING: ['VERIFYING', 'INVALID', 'REJECTED'],
  VERIFYING: ['ROOT_PENDING', 'LIVE', 'CONSUMED', 'EXPIRED', 'INVALID', 'REJECTED'],
  ROOT_PENDING: ['LIVE', 'CONSUMED', 'EXPIRED', 'INVALID', 'REJECTED'],
  LIVE: ['SETTLEMENT_PENDING', 'ROOT_PENDING', 'CONSUMED', 'EXPIRED'],
  SETTLEMENT_PENDING: ['SETTLED', 'LIVE', 'CONSUMED', 'EXPIRED'],
  SETTLED: [],
  CONSUMED: [],
  EXPIRED: [],
  INVALID: [],
  REJECTED: [],
};

const full: OfferEvidence = {
  decodeOk: true,
  twoSided: true,
  proofPresent: true,
  campaignMatched: true,
  termsValid: true,
  rootsKnown: true,
  anySpent: false,
  expired: false,
  settledConfirmed: false,
  inOpenBatch: false,
};

describe('transition table', () => {
  const pairs = OFFER_STATUSES.flatMap((from) => OFFER_STATUSES.map((to) => [from, to] as const));

  it('covers all 11 statuses', () => {
    expect(OFFER_STATUSES).toHaveLength(11);
    expect(Object.keys(TRANSITIONS).sort()).toEqual([...OFFER_STATUSES].sort());
  });

  it.each(pairs)('%s → %s matches the specified table', (from, to) => {
    const allowed = EXPECTED[from].includes(to);
    expect(canTransition(from, to)).toBe(allowed);
    if (allowed) expect(() => assertTransition(from, to)).not.toThrow();
    else expect(() => assertTransition(from, to)).toThrow(/illegal offer transition/);
  });

  it('terminal statuses have no outgoing edge', () => {
    for (const s of TERMINAL_STATUSES) expect(TRANSITIONS[s]).toEqual([]);
    expect([...TERMINAL_STATUSES].sort()).toEqual(['CONSUMED', 'EXPIRED', 'INVALID', 'REJECTED', 'SETTLED']);
  });

  it('SETTLED is reachable only from SETTLEMENT_PENDING', () => {
    expect(OFFER_STATUSES.filter((s) => canTransition(s, 'SETTLED'))).toEqual(['SETTLEMENT_PENDING']);
  });

  it('LIVE is reachable only after verification', () => {
    expect(OFFER_STATUSES.filter((s) => canTransition(s, 'LIVE')).sort()).toEqual(['ROOT_PENDING', 'SETTLEMENT_PENDING', 'VERIFYING']);
  });

  it('pathTo collapses the pipeline but never skips a forbidden edge', () => {
    expect(pathTo('RECEIVED', 'LIVE')).toEqual(['DECODING', 'VERIFYING', 'LIVE']);
    expect(pathTo('RECEIVED', 'REJECTED')).toEqual(['REJECTED']);
    expect(pathTo('RECEIVED', 'SETTLED')).toBeNull();
    expect(pathTo('LIVE', 'SETTLED')).toBeNull();
    expect(pathTo('CONSUMED', 'LIVE')).toBeNull();
    expect(pathTo('LIVE', 'LIVE')).toEqual([]);
  });
});

describe('decide: evidence rules', () => {
  it('full evidence → LIVE (from RECEIVED, ROOT_PENDING)', () => {
    expect(decide('RECEIVED', full)).toEqual({ status: 'LIVE', reason: 'verified' });
    expect(decide('ROOT_PENDING', full).status).toBe('LIVE');
    expect(decide('LIVE', full)).toEqual({ status: 'LIVE', reason: 'verified' });
  });

  it.each([
    ['decodeOk', false, 'INVALID', 'decode_failed'],
    ['twoSided', false, 'REJECTED', 'not_two_sided'],
    ['proofPresent', false, 'REJECTED', 'unproven'],
    ['campaignMatched', false, 'REJECTED', 'no_registered_campaign_for_wanted_token'],
    ['termsValid', false, 'REJECTED', 'terms_mismatch'],
    ['anySpent', true, 'CONSUMED', 'input_nullifier_spent'],
    ['expired', true, 'EXPIRED', 'expired'],
  ] as const)('%s=%s from RECEIVED → %s', (k, v, status, reason) => {
    expect(decide('RECEIVED', { ...full, [k]: v })).toEqual({ status, reason });
  });

  it('unknown or unchecked roots never yield LIVE (fail closed)', () => {
    expect(decide('RECEIVED', { ...full, rootsKnown: false })).toEqual({ status: 'ROOT_PENDING', reason: 'root_unknown' });
    expect(decide('RECEIVED', { ...full, rootsKnown: null })).toEqual({ status: 'ROOT_PENDING', reason: 'roots_unchecked' });
    expect(decide('LIVE', { ...full, rootsKnown: null }).status).toBe('ROOT_PENDING');
  });

  it('a spent input beats everything except a confirmed settlement', () => {
    expect(decide('LIVE', { ...full, anySpent: true, expired: true }).status).toBe('CONSUMED');
    expect(decide('SETTLEMENT_PENDING', { ...full, anySpent: true, settledConfirmed: true }).status).toBe('SETTLED');
  });

  it('settledConfirmed cannot jump LIVE → SETTLED', () => {
    expect(decide('LIVE', { ...full, settledConfirmed: true }).status).not.toBe('SETTLED');
  });

  it('open batch membership → SETTLEMENT_PENDING; released batch → back to LIVE', () => {
    expect(decide('LIVE', { ...full, inOpenBatch: true })).toEqual({ status: 'SETTLEMENT_PENDING', reason: 'in_open_batch' });
    expect(decide('SETTLEMENT_PENDING', { ...full, inOpenBatch: true }).status).toBe('SETTLEMENT_PENDING');
    expect(decide('SETTLEMENT_PENDING', full)).toEqual({ status: 'LIVE', reason: 'batch_released' });
  });

  it('terminal statuses never change, whatever the evidence', () => {
    for (const s of TERMINAL_STATUSES) {
      expect(decide(s, full).status).toBe(s);
      expect(decide(s, { ...full, anySpent: true }).status).toBe(s);
    }
  });

  it('a structural failure after LIVE cannot move to a forbidden state', () => {
    // LIVE has no edge to REJECTED/INVALID: the decision stays put with a no-path reason.
    expect(decide('LIVE', { ...full, termsValid: false })).toEqual({ status: 'LIVE', reason: 'no_path_to_rejected' });
  });

  it('every decision is a legal transition', () => {
    const keys = Object.keys(full) as (keyof OfferEvidence)[];
    for (const from of OFFER_STATUSES) {
      for (let mask = 0; mask < 1 << keys.length; mask++) {
        const ev = { ...full };
        keys.forEach((k, i) => {
          if (mask & (1 << i)) (ev as Record<string, unknown>)[k] = k === 'rootsKnown' ? false : !full[k];
        });
        const d = decide(from, ev);
        expect(d.status === from || pathTo(from, d.status) !== null).toBe(true);
      }
    }
  });
});
