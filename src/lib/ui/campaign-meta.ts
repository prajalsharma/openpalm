// Presentation facts derived from a campaign's own published text. Nothing here is invented:
// the region is shown only when the campaign names a known place; otherwise the category is used.
import type { Campaign } from '@/types/domain';
import { categoryLabel } from './labels';

const PLACES: { re: RegExp; label: string }[] = [
  { re: /trishuli/i, label: 'Trishuli corridor, Nepal' },
  { re: /\bnepal\b|kathmandu/i, label: 'Nepal' },
  { re: /\bhaa\b/i, label: 'Haa, Bhutan' },
  { re: /\bbhutan\b|thimphu/i, label: 'Bhutan' },
  { re: /\baceh\b|north sumatra|sumatra/i, label: 'Aceh and North Sumatra, Indonesia' },
  { re: /\bindonesia\b/i, label: 'Indonesia' },
];

export function regionOf(c: Pick<Campaign, 'title' | 'summary'> & Partial<Pick<Campaign, 'problemStatement'>>): string | null {
  const text = `${c.title} ${c.summary} ${c.problemStatement ?? ''}`;
  return PLACES.find((p) => p.re.test(text))?.label ?? null;
}

/** Every campaign runs on a test network with tUSD (no monetary value), so every one carries this label. */
export const DEMO_LABEL = 'Test-network demonstration';

export function coverFacts(c: Pick<Campaign, 'title' | 'summary' | 'category' | 'slug'> & Partial<Pick<Campaign, 'problemStatement'>>) {
  return { region: regionOf(c), category: categoryLabel(c.category), seed: c.slug };
}
