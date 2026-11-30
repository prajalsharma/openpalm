# Funding tokens

How OpenPalm takes money today, and how it is set up to take NIGHT, USDM and a shielded stablecoin without changing the registry.

## The constraint

An OpenPalm pledge is a Zswap offer over a **shielded** coin. That is what keeps a giver private and lets one coin back several campaigns. So the registry can only be funded in shielded tokens.

Midnight has three kinds of token (audit of 30 Nov 2026, sources in the session notes and the links below):

| Kind | Examples | Fits OpenPalm |
|---|---|---|
| Native shielded coin | tUSD (ours), a shielded stablecoin if one ships this way | Yes, directly. The registry stores a funding colour per campaign. |
| Native public (unshielded) coin | NIGHT, bridged USDM | Not directly. Through the gateway below. |
| Balance inside an issuer's contract | A freezable, account-style stablecoin | No. It cannot be put in an offer, and the registry cannot call an arbitrary third-party token contract yet. |

Midnight's docs state there is no mechanism to move a token between the public and shielded pools. A dollar stablecoin that is both private and issuer-controlled (freeze, blocklist) is listed as a gap in Midnight's own proposals.

## The gateway

`contracts/ShieldGateway.compact` bridges the two pools at the application layer.

- `wrap(recipient, amount, nonce)`: takes `amount` of one public token with `receiveUnshielded` and mints `amount` of the gateway's own shielded token to `recipient` with `mintShieldedToken`.
- `unwrap(coin, to)`: absorbs a shielded coin of the gateway's token with `receiveShielded` and pays the same amount of the public token to the public address `to` with `sendUnshielded`.

One deployment wraps one token, fixed in the constructor and public. Deploy one for NIGHT (the all-zero colour) and one for USDM. A campaign is then registered with the gateway token's colour, `tokenType(pad(32, "openpalm:shielded"), gatewayAddress)`, as its funding token. The registry is unchanged.

Properties, each covered by `tests/contract/gateway.sim.test.ts`:

- **Backed one for one.** `reserve` always equals `totalWrapped - totalUnwrapped`.
- **No privileged path.** The contract exports `wrap` and `unwrap` only. No owner, pause, fee or sweep.
- **Only its own token redeems.** Any other colour, including the underlying token and another gateway's token, is rejected.
- **Explicit recipient.** `unwrap` pays an address passed as an argument, never `ownPublicKey()`.

What stays public: the underlying token, each wrap amount, each unwrap amount and its recipient, and the totals. A wrap followed at once by an unwrap of the same amount is linkable by amount and timing.

## Status, stated exactly

| Token | Route | Status |
|---|---|---|
| tUSD | Direct | Live on Preview. All three demonstration campaigns use it. |
| NIGHT | Gateway | Contract written, compiles on Compact 0.36.0, simulator tests pass. Not deployed. |
| USDM | Gateway | Same contract. Not deployed. Also depends on contract custody of USDM: two public projects report it working on Preview and two report it rejected, and Midnight's servicedesk issue 117 on unshielded receives was still open on 2 Nov 2026. |
| ShieldUSD | Direct, if it ships as a native shielded token | Waiting on the issuer. Last public evidence is a minimal contract on Preview in March 2026. |

The gateway has had no external review and is for test networks only.

## What it would take to switch a campaign

1. Deploy a gateway for the token (one transaction).
2. Register the campaign with the gateway token's colour as `fundingColor`.
3. Add the token's symbol and decimals to `src/lib/ui/funding-tokens.ts`. The site currently labels amounts as tUSD in several places; those labels need to read from the campaign's token.

## Sources

- Midnight docs, tokens overview: https://docs.midnight.network/tokens/overview
- USDM bridge guide (VIA Labs): https://developer.vialabs.tech/docs/examples/guides/usdm-cardano-midnight/
- Midnight servicedesk issue 117: https://github.com/midnightntwrk/servicedesk/issues/117
- MIP-0011 native shielded token, MPS-0013 Zswap business logic: https://github.com/midnightntwrk/midnight-improvement-proposals
