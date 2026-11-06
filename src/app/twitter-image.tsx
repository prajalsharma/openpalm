import { brandOg, OG_SIZE } from '@/lib/ui/og';

export const alt = 'OpenPalm: private giving, public proof';
export const size = OG_SIZE;
export const contentType = 'image/png';

export default function Image() {
  return brandOg();
}
