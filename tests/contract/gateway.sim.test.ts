// ShieldGateway in the Compact simulator: wrap a public token into a shielded
// one 1:1 and back. Checks the public accounting, the solvency invariant
// (reserve == shielded supply outstanding), and every rejection.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { rawTokenType } from '@midnight-ntwrk/midnight-js-protocol/v9';
import { Sim, expectRejects } from '../helpers/sim.js';
import { Contract, ledger, pureCircuits } from '../../contracts/managed/ShieldGateway/contract/index.js';

const b32 = () => new Uint8Array(randomBytes(32));
const toHex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const NIGHT = new Uint8Array(32); // the all-zero colour is the native token
const USDM = b32(); // stands in for a bridged stablecoin's colour
const U = 1_000_000n;

const deploy = (underlying: Uint8Array) =>
  Sim.deploy({ contract: new Contract<Record<string, never>>({}), ledger, privateState: {} as Record<string, never>, args: [underlying] });

type G = Awaited<ReturnType<typeof deploy>>;
const pk = () => ({ bytes: b32() });
const shielded = (g: G) => rawTokenType(pureCircuits.shieldedDomain(), g.address);
const coinOf = (g: G, value: bigint) => ({ nonce: b32(), color: Buffer.from(shielded(g), 'hex'), value });
const user = () => ({ bytes: b32() });

/** Outputs the last call addressed to the contract itself (receiveShielded). */
const absorbed = (g: G) =>
  (g.lastZswap() as unknown as { outputs: { coinInfo: { color: Uint8Array; value: bigint }; recipient: { is_left: boolean } }[] }).outputs
    .filter((o) => !o.recipient.is_left)
    .map((o) => ({ color: toHex(o.coinInfo.color), value: o.coinInfo.value }));

describe('ShieldGateway: deployment', () => {
  it('fixes the underlying token at deployment and starts empty', async () => {
    const g = await deploy(USDM);
    const l = g.ledger();
    expect(toHex(l.underlying)).toBe(toHex(USDM));
    expect(l.reserve).toBe(0n);
    expect(l.totalWrapped).toBe(0n);
    expect(l.totalUnwrapped).toBe(0n);
  });

  it('accepts NIGHT (the zero colour) as the underlying token', async () => {
    const g = await deploy(NIGHT);
    expect(toHex(g.ledger().underlying)).toBe('00'.repeat(32));
  });

  it('two gateways have different shielded colours even for the same underlying', async () => {
    const a = await deploy(USDM);
    const b = await deploy(USDM);
    expect(shielded(a)).not.toBe(shielded(b));
  });
});

describe('ShieldGateway: wrap', () => {
  it('adds the same amount to the reserve and to the wrapped total', async () => {
    const g = await deploy(USDM);
    await g.call('wrap', pk(), 100n * U, b32());
    await g.call('wrap', pk(), 25n * U, b32());
    const l = g.ledger();
    expect(l.reserve).toBe(125n * U);
    expect(l.totalWrapped).toBe(125n * U);
    expect(l.wrapCount).toBe(2n);
    expect(l.totalUnwrapped).toBe(0n);
  });

  it('rejects a zero amount and changes nothing', async () => {
    const g = await deploy(USDM);
    await expectRejects(() => g.call('wrap', pk(), 0n, b32()), 'Amount must be greater than zero');
    expect(g.ledger().reserve).toBe(0n);
    expect(g.ledger().wrapCount).toBe(0n);
  });
});

describe('ShieldGateway: unwrap', () => {
  it('absorbs the shielded coin and releases the same amount', async () => {
    const g = await deploy(USDM);
    await g.call('wrap', pk(), 100n * U, b32());
    await g.call('unwrap', coinOf(g, 40n * U), user());
    const l = g.ledger();
    expect(l.reserve).toBe(60n * U);
    expect(l.totalUnwrapped).toBe(40n * U);
    expect(l.unwrapCount).toBe(1n);
    expect(absorbed(g)).toEqual([{ color: shielded(g), value: 40n * U }]);
  });

  it('keeps reserve == wrapped - unwrapped through a mixed sequence, down to zero', async () => {
    const g = await deploy(NIGHT);
    await g.call('wrap', pk(), 70n * U, b32());
    await g.call('unwrap', coinOf(g, 30n * U), user());
    await g.call('wrap', pk(), 5n * U, b32());
    await g.call('unwrap', coinOf(g, 45n * U), user());
    const l = g.ledger();
    expect(l.reserve).toBe(l.totalWrapped - l.totalUnwrapped);
    expect(l.reserve).toBe(0n);
  });

  it('rejects a coin of any other colour, so a worthless token cannot drain the reserve', async () => {
    const g = await deploy(USDM);
    await g.call('wrap', pk(), 100n * U, b32());
    const foreign = { nonce: b32(), color: b32(), value: 100n * U };
    await expectRejects(() => g.call('unwrap', foreign, user()), "This is not the gateway's shielded token");
    // The underlying token itself is not accepted either: only the shielded token redeems.
    await expectRejects(() => g.call('unwrap', { nonce: b32(), color: USDM, value: 1n }, user()), "This is not the gateway's shielded token");
    // Nor is another gateway's shielded token.
    const other = await deploy(USDM);
    await expectRejects(() => g.call('unwrap', coinOf(other, 1n * U), user()), "This is not the gateway's shielded token");
    expect(g.ledger().reserve).toBe(100n * U);
  });

  it('rejects more than the reserve holds, and a zero-value coin', async () => {
    const g = await deploy(USDM);
    await g.call('wrap', pk(), 10n * U, b32());
    await expectRejects(() => g.call('unwrap', coinOf(g, 10n * U + 1n), user()), 'The reserve does not cover this amount');
    await expectRejects(() => g.call('unwrap', coinOf(g, 0n), user()), 'Amount must be greater than zero');
    expect(g.ledger().reserve).toBe(10n * U);
    expect(g.ledger().unwrapCount).toBe(0n);
  });

  it('rejects any unwrap on an empty gateway', async () => {
    const g = await deploy(USDM);
    await expectRejects(() => g.call('unwrap', coinOf(g, 1n), user()), 'The reserve does not cover this amount');
  });
});

describe('ShieldGateway: no privileged path', () => {
  it('exposes only wrap and unwrap: no owner, pause, fee or sweep circuit', () => {
    expect(Object.keys(new Contract({}).impureCircuits).sort()).toEqual(['unwrap', 'wrap']);
  });
});
