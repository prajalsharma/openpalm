// Evidence upload checks: allow-listed types by magic bytes (the declared
// Content-Type is ignored), size cap, server-side sha256.
import { createHash } from 'node:crypto';
import type { EvidenceRecord } from '@/types/domain';

export const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;

export type EvidenceMime = EvidenceRecord['mimeType'];

export function sniffEvidenceMime(b: Uint8Array): EvidenceMime | null {
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) {
    return 'application/pdf'; // %PDF-
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 8 &&
    b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 // WEBP
  ) {
    return 'image/webp';
  }
  return null;
}

export function sha256OfBytes(b: Uint8Array): string {
  return createHash('sha256').update(b).digest('hex');
}

/** Keep a display name only: strip paths, control chars and odd characters; cap length. */
export function sanitizeFileName(name: string, mime: EvidenceMime): string {
  const base = (name.split(/[\\/]/).pop() ?? '').normalize('NFKC');
  const cleaned = base.replace(/[^\p{L}\p{N} ._()\-]/gu, '_').replace(/\s+/g, ' ').trim().slice(0, 150);
  const ext = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[mime];
  const withoutExt = cleaned.replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'evidence';
  return `${withoutExt}${ext}`;
}
