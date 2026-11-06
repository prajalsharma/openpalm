// Redaction of obvious personal identifiers / secrets from free text before it is sent to the LLM.
// Best-effort: emails, phone numbers, long hex strings (keys, secrets, hashes) and Midnight
// bech32m addresses. Seed phrases / names are not reliably detectable, so the AI routes never
// accept wallet data in the first place; only campaign text and evidence files reach the model.

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// +<country><digits> (no separators), e.g. +14155550123
const PHONE_INTL_COMPACT = /\+\d{8,15}\b/g;
// Grouped numbers with separators, e.g. (415) 555-0123, +44 20 7946 0958, 415.555.0123
const PHONE_GROUPED = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}(?:[\s.-]\d{2,5}){1,4}/g;
// 0x-prefixed or bare hex >= 40 chars: private keys, secrets, commitments
const LONG_HEX = /\b(?:0x)?[0-9a-fA-F]{40,}\b/g;
// Midnight bech32m addresses / keys (mn_addr…, mn_shield-addr…, mn_shield-esk…)
const MIDNIGHT_BECH32 = /\bmn_[a-z_-]*1[02-9ac-hj-np-z]{20,}\b/gi;

function digitCount(s: string): number {
  let n = 0;
  for (const c of s) if (c >= '0' && c <= '9') n++;
  return n;
}

export interface RedactionResult {
  text: string;
  redactions: number;
}

export function redactPII(input: string): RedactionResult {
  let redactions = 0;
  let text = input.replace(EMAIL, () => {
    redactions++;
    return '[redacted-email]';
  });
  text = text.replace(MIDNIGHT_BECH32, () => {
    redactions++;
    return '[redacted-address]';
  });
  text = text.replace(LONG_HEX, () => {
    redactions++;
    return '[redacted-hex]';
  });
  text = text.replace(PHONE_INTL_COMPACT, () => {
    redactions++;
    return '[redacted-phone]';
  });
  text = text.replace(PHONE_GROUPED, (m) => {
    // Need >= 9 digits and at least one separator group to look like a phone number;
    // plain amounts like "50,000" or "2025-10-01" style dates stay (dates have 8 digits).
    const digits = digitCount(m);
    if (digits < 9 || digits > 15) return m;
    redactions++;
    return '[redacted-phone]';
  });
  return { text, redactions };
}

export function redact(input: string): string {
  return redactPII(input).text;
}
