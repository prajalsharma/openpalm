// Illustrative photographs of each demonstration campaign's region. Real places, never the project
// itself and never people affected by a disaster. Every image's licence was checked on its source
// page (Wikimedia Commons) and is credited wherever it appears. Credits also in THIRD_PARTY_NOTICES.md.
// Files: public/campaigns/<slug>.webp, 1600px wide WebP made from the Commons file.

export type CampaignPhoto = {
  src: string;
  width: number;
  height: number;
  blur: string;
  alt: string;
  credit: { author: string; licence: string; licenceUrl: string; source: string; sourceUrl: string; modified: string };
};

export const PHOTO_CAPTION = 'Illustrative photo of the region';

const PHOTOS: Record<string, CampaignPhoto> = {
  'demo-nepal-trishuli-footbridge': {
    src: '/campaigns/demo-nepal-trishuli-footbridge.webp',
    width: 1600,
    height: 960,
    blur: 'data:image/webp;base64,UklGRloAAABXRUJQVlA4IE4AAADQAQCdASoQAAoAA4BaJZAAAxaHPHMqsAD+89DiQYZevGYl4rpyF999H5j3mCSTCG20n0AsDrgpObGGtJzITKunGszydlX1hwHE/aZbQAA=',
    alt: 'A suspension bridge over the Trishuli River at Malekhu, Nepal, between green hills',
    credit: {
      author: 'Anup Sadi',
      licence: 'CC BY-SA 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
      source: 'Wikimedia Commons',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Trishuli_River_bridge_at_Malekhu.jpg',
      modified: 'Cropped (date stamp removed), resized, converted to WebP',
    },
  },
  'demo-bhutan-haa-shelter-water': {
    src: '/campaigns/demo-bhutan-haa-shelter-water.webp',
    width: 1600,
    height: 1200,
    blur: 'data:image/webp;base64,UklGRloAAABXRUJQVlA4IE4AAADwAQCdASoQAAwAA4BaJZQAAu1ncC85xAAA/uKIMuNrs+2eePYLiH2MFXm9FaK9Dz4S/T6rRaDRgnm0kkOuW13W56jsMZRaOfLRhPlIAAA=',
    alt: 'A river running through a forested valley in Haa, Bhutan',
    credit: {
      author: 'Vinayaraj',
      licence: 'CC BY-SA 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
      source: 'Wikimedia Commons',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Haa_valley,_Ha_-_during_LGFC_-_Bhutan_2019_(18).jpg',
      modified: 'Resized, converted to WebP',
    },
  },
  'demo-aceh-clean-water': {
    src: '/campaigns/demo-aceh-clean-water.webp',
    width: 1600,
    height: 1200,
    blur: 'data:image/webp;base64,UklGRlQAAABXRUJQVlA4IEgAAADwAQCdASoQAAwAA4BaJbAC7AD0E8A7jgAA/qoYsiyYSApEmswTuJRDShntiqlwjKI9Atq3CzhmjmgfW5ynfw+N8HyZKp9AAAA=',
    alt: 'Terraced rice fields below forested hills in Gayo Lues, Aceh, Indonesia',
    credit: {
      author: 'a_rabin',
      licence: 'CC BY 2.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/2.0/',
      source: 'Wikimedia Commons',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Gayo_Lues_rice_fields.jpg',
      modified: 'Resized, converted to WebP',
    },
  },
};

export const photoFor = (slug: string | null | undefined): CampaignPhoto | null => (slug ? (PHOTOS[slug] ?? null) : null);
