// "Sign in with Midnight" message (SIWE-style, EIP-4361 shaped).
//
// Pure and shared by client and server: the browser builds the message from
// the server's nonce, the wallet signs it (`signData`, encoding 'text'), and
// the server parses it back and checks every field. Parsing is strict: the
// parsed fields are re-rendered and must reproduce the input byte for byte,
// so there is exactly one accepted spelling of any message.

export const SIWM_APP_NAME = 'OpenPalm';
export const SIWM_STATEMENT = 'Sign in to organise or review on OpenPalm. This does not move funds or approve a transaction.';
export const SIWM_MAX_LENGTH = 2_000;

const NETWORK_LABELS: Record<string, string> = {
  preview: 'Midnight Preview',
  preprod: 'Midnight Preprod',
  mainnet: 'Midnight Mainnet',
  undeployed: 'Midnight Local',
};

export function networkLabel(networkId: string): string {
  return NETWORK_LABELS[networkId] ?? `Midnight ${networkId}`;
}

function networkFromLabel(label: string): string | null {
  for (const [id, l] of Object.entries(NETWORK_LABELS)) if (l === label) return id;
  return null;
}

export interface SignInMessageFields {
  /** Host (and port) of the site, e.g. "openpalm.vercel.app" or "localhost:3000". */
  domain: string;
  /** Bech32m unshielded address, e.g. "mn_addr_preview1…". */
  address: string;
  /** Origin the sign-in is for, e.g. "https://openpalm.vercel.app". */
  uri: string;
  /** Midnight network id the wallet is connected to ("preview"). */
  networkId: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
}

export function buildSignInMessage(f: SignInMessageFields): string {
  return [
    `${f.domain} wants you to sign in to ${SIWM_APP_NAME} with your Midnight account:`,
    f.address,
    '',
    SIWM_STATEMENT,
    '',
    `URI: ${f.uri}`,
    `Network: ${networkLabel(f.networkId)}`,
    `Nonce: ${f.nonce}`,
    `Issued At: ${f.issuedAt}`,
    `Expiration Time: ${f.expirationTime}`,
  ].join('\n');
}

export class SignInMessageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignInMessageError';
  }
}

const HEADER = new RegExp(`^([A-Za-z0-9.-]+(?::[0-9]{1,5})?) wants you to sign in to ${SIWM_APP_NAME} with your Midnight account:$`);
const ADDRESS = /^mn_addr(?:_[a-z0-9]+)?1[02-9ac-hj-np-z]{20,180}$/;
const NONCE = /^[A-Za-z0-9]{16,64}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

function field(line: string | undefined, name: string): string {
  const prefix = `${name}: `;
  if (!line || !line.startsWith(prefix)) throw new SignInMessageError(`Missing "${name}".`);
  return line.slice(prefix.length);
}

/** Parse a message produced by buildSignInMessage. Throws SignInMessageError on anything else. */
export function parseSignInMessage(message: string): SignInMessageFields {
  if (typeof message !== 'string' || message.length === 0 || message.length > SIWM_MAX_LENGTH) {
    throw new SignInMessageError('Message is empty or too long.');
  }
  if (/\r/.test(message)) throw new SignInMessageError('Unexpected line ending.');
  const lines = message.split('\n');
  if (lines.length !== 10) throw new SignInMessageError('Unexpected message shape.');
  const header = HEADER.exec(lines[0]!);
  if (!header) throw new SignInMessageError('Unexpected header.');
  const address = lines[1]!;
  if (!ADDRESS.test(address)) throw new SignInMessageError('Not a Midnight unshielded address.');
  if (lines[2] !== '' || lines[3] !== SIWM_STATEMENT || lines[4] !== '') throw new SignInMessageError('Unexpected statement.');
  const uri = field(lines[5], 'URI');
  const networkId = networkFromLabel(field(lines[6], 'Network'));
  if (!networkId) throw new SignInMessageError('Unknown network.');
  const nonce = field(lines[7], 'Nonce');
  if (!NONCE.test(nonce)) throw new SignInMessageError('Bad nonce.');
  const issuedAt = field(lines[8], 'Issued At');
  const expirationTime = field(lines[9], 'Expiration Time');
  if (!ISO.test(issuedAt) || !ISO.test(expirationTime)) throw new SignInMessageError('Bad timestamp.');
  const fields: SignInMessageFields = { domain: header[1]!, address, uri, networkId, nonce, issuedAt, expirationTime };
  if (buildSignInMessage(fields) !== message) throw new SignInMessageError('Message is not in canonical form.');
  return fields;
}

/** Short display form of an address: "mn_addr_preview1at9y…r6rj". */
export function shortAddress(address: string): string {
  const sep = address.lastIndexOf('1');
  const head = sep > 0 ? address.slice(0, Math.min(address.length, sep + 5)) : address.slice(0, 14);
  return address.length <= head.length + 6 ? address : `${head}…${address.slice(-4)}`;
}

/** Very short form for tight spaces (header, display names): "at9y…r6rj". */
export function compactAddress(address: string): string {
  const sep = address.lastIndexOf('1');
  const data = sep > 0 ? address.slice(sep + 1) : address;
  return data.length <= 10 ? data : `${data.slice(0, 4)}…${data.slice(-4)}`;
}
