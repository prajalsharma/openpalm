// The real-world cases behind OpenPalm. Shared by the home page chapters and /why.
// Every fact here comes from the linked source and nothing else. Do not add figures
// without a source; do not round, extrapolate or combine.

/** `org` and `year` drive the "Source: Org (Year)" line; year only where the source itself shows it. */
export type Source = { label: string; org: string; year?: number; href: string };

export type Chapter = {
  id: string;
  title: string;
  /** Large figure. `value` counts up; `prefix`/`suffix` frame it. Null for a chapter with no sourced number. */
  stat: { value: number; prefix?: string; suffix?: string; caption: string } | null;
  /** Shown in place of a number when `stat` is null. */
  statWord?: { text: string; caption: string };
  /** One plain sentence for the home page. */
  line: string;
  /** Longer form for /why. Each entry is a paragraph. */
  long: string[];
  answer: string;
  /** How OpenPalm handles it, in one or two sentences for /why. */
  answerLong: string;
  sources: Source[];
};

export const CHAPTERS: Chapter[] = [
  {
    id: 'leak',
    title: 'Donor lists leak.',
    stat: { value: 92_845, caption: 'donors named in one leak' },
    line: 'In 2022 the database of the crowdfunding platform GiveSendGo was leaked: the names, emails and locations of 92,845 donors, then the full donor history of every campaign. Newsrooms contacted donors and published their names.',
    long: [
      'In 2022 the database of the crowdfunding platform GiveSendGo was leaked. The first release held the names, email addresses and locations of 92,845 donors. A second release added the full donor history of every campaign on the site.',
      'Newsrooms went through the files, contacted donors and published their names. Whatever anyone thinks of the cause, a donor list that exists can be leaked, and once it is out it cannot be taken back.',
    ],
    answer: 'OpenPalm keeps no donor list. There is nothing to leak.',
    answerLong:
      'A pledge on OpenPalm is a shielded coin signed in the giver’s own wallet. The platform never receives a name, an email or a card number, so its database holds campaigns, reviewers and public totals, not people.',
    sources: [
      { label: 'Vice', org: 'Vice', year: 2022, href: 'https://www.vice.com/en/article/givesendgo-donor-list-hacker-leak' },
      { label: 'CyberScoop', org: 'CyberScoop', year: 2022, href: 'https://cyberscoop.com/freedom-convoy-donors-exposed-in-possible-cyberattack-on-givesendgo-crowdfunding-site/' },
    ],
  },
  {
    id: 'crime',
    title: 'Giving can be a crime.',
    stat: { value: 76, prefix: 'At least ', caption: 'criminal cases over donations' },
    line: 'Russia has opened at least 76 criminal cases over donations to an anti-corruption foundation. One man was sentenced to 3 years for donating €16; another to 3.5 years for €38. Investigators found donors through the payment processor.',
    long: [
      'Russia has opened at least 76 criminal cases over donations to the Anti-Corruption Foundation after it was labelled extremist.',
      'A man was sentenced to three years in prison for donating €16. Another was sentenced to three and a half years for €38. Investigators found the donors through the payment processor.',
    ],
    answer: 'Pledges are shielded coins. No payment processor, no merchant ID, nothing to subpoena.',
    answerLong:
      'There is no card network or payment processor between the giver and the cause, so there is no merchant record to request. The chain sees a shielded coin, not a person.',
    sources: [
      {
        label: 'Meduza',
        org: 'Meduza',
        year: 2025,
        href: 'https://meduza.io/en/news/2025/08/04/russia-has-opened-76-criminal-cases-over-donations-to-navalny-founded-anti-corruption-foundation-in-past-three-years',
      },
      {
        label: 'Novaya Gazeta Europe',
        org: 'Novaya Gazeta Europe',
        year: 2025,
        href: 'https://novayagazeta.eu/amp/en/articles/2025/07/15/russian-man-sentenced-to-3-years-in-prison-for-donating-eur16-to-navalnys-anti-corruption-foundation-en-news',
      },
    ],
  },
  {
    id: 'order',
    title: 'Funds get ordered to name donors.',
    stat: { value: 259, prefix: 'HK$', suffix: 'M', caption: 'raised before the fund stopped' },
    line: 'In 2021 Hong Kong national security police asked a relief fund for arrested protesters for details of its donors. The fund, which had raised HK$259 million, stopped taking donations.',
    long: [
      'In 2021 Hong Kong’s national security police served a court order on a relief fund for arrested protesters, asking for details of its donors.',
      'The fund had raised HK$259 million. It then stopped accepting donations.',
    ],
    answer: 'An organiser cannot hand over what it never had.',
    answerLong:
      'Organisers on OpenPalm see pledge amounts and settled totals, never who gave. An order to produce the donor list has nothing to produce.',
    sources: [
      { label: 'Hong Kong Free Press, court order', org: 'Hong Kong Free Press', year: 2021, href: 'https://hongkongfp.com/2021/09/01/hong-kong-police-serve-court-order-to-protester-support-fund-for-info-in-national-security-probe-reports/' },
      { label: 'Hong Kong Free Press, fund stops', org: 'Hong Kong Free Press', year: 2021, href: 'https://hongkongfp.com/2021/09/06/hong-kong-fund-supporting-arrested-protesters-stops-accepting-donations-amid-police-pressure/' },
    ],
  },
  {
    id: 'scams',
    title: 'Scams follow every disaster.',
    stat: { value: 96, prefix: '$', suffix: 'M', caption: 'lost to fake appeals in 2024' },
    line: 'The FBI received about 4,500 complaints about fake charities, crowdfunding and disaster-relief schemes in 2024, with about $96 million lost. Scammers copy logos and post fake QR codes within days.',
    long: [
      'The FBI’s Internet Crime Complaint Center received about 4,500 complaints in 2024 about fraudulent charities, crowdfunding and disaster-relief schemes, with about $96 million lost.',
      'After a disaster, scammers copy official logos and post fake QR codes within days.',
    ],
    answer: 'Nothing moves until named reviewers attest and the target is met. A copycat appeal has nothing to collect.',
    answerLong:
      'Pledged money stays in the giver’s wallet until three named reviewers have attested in public and the target is reached. A copied page cannot settle, so it never receives anything.',
    sources: [
      { label: 'FBI IC3 public service announcement', org: 'FBI IC3', year: 2025, href: 'https://www.ic3.gov/PSA/2025/PSA250116' },
      { label: 'Everhem', org: 'Everhem', href: 'https://development.everhem.com/nepal-flood-relief-fund-racked-billions-fast' },
    ],
  },
  {
    id: 'stranded',
    title: 'Money gets stranded and totals are hidden.',
    stat: { value: 107, caption: 'fundraisers for the same victims' },
    line: 'After Nepal’s 2025 protests, 107 fundraisers appeared for the same victims. 50 raised nothing. Some were opened in victims’ names without consent, and two months later many victims had received nothing.',
    long: [
      'After Nepal’s 2025 protests, 107 separate fundraisers appeared for the same victims. 50 of them raised nothing.',
      'Some were opened in victims’ names without their consent. Two months later, many victims had received nothing, and the totals were not visible to anyone outside.',
    ],
    answer: 'One pledge can back several causes; the first to be funded uses it, the others end on their own. Totals are read from the chain.',
    answerLong:
      'The same funds can be pledged to several campaigns at once. Whichever reaches its target first settles and uses them; the other pledges end without a refund step. Every settled total is read from the chain by anyone.',
    sources: [{ label: 'Asia News Network', org: 'Asia News Network', href: 'https://asianews.network/?p=238548' }],
  },
  {
    id: 'hidden',
    title: 'The person you help may need to stay hidden.',
    stat: null,
    statWord: { text: 'Every detail', caption: 'can point to where someone is' },
    line: 'Survivors of domestic violence must keep their location private. Campaign updates, photos and details can reveal where someone is and what they are doing, including to someone who donates only to watch.',
    long: [
      'Survivors of domestic violence must keep their location private. Survivors and their advocates plan around a simple risk: campaign updates, photos and personal details can reveal where someone is and what they are doing.',
      'On an ordinary fundraising page, anyone can read those updates, including someone who donates only to watch.',
    ],
    answer: 'Mark a campaign sensitive and the details stay with three named reviewers. Donors and the public see that qualified people checked, not what they saw.',
    answerLong:
      'When an organiser marks a campaign sensitive, beneficiary details and evidence go to the three named reviewers only. The public sees their attestations and a fingerprint of each file on chain: proof that someone qualified checked, without the details themselves.',
    sources: [
      { label: 'CoinDesk', org: 'CoinDesk', href: 'https://coindesk.com/sexual-assault-survivor-crypto-women-bitcoin' },
      { label: 'Simon Fraser University research', org: 'Simon Fraser University', href: 'https://summit.sfu.ca/item/38373' },
    ],
  },
];

export const hostOf = (href: string) => {
  try {
    return new URL(href).hostname.replace(/^www\./, '');
  } catch {
    return href;
  }
};

/** Every source, numbered once in chapter order, for footnote markers and the sources list. */
export const NUMBERED_SOURCES: (Source & { n: number; chapter: string })[] = CHAPTERS.flatMap((c) =>
  c.sources.map((src) => ({ ...src, chapter: c.id })),
).map((s, i) => ({ ...s, n: i + 1 }));

export const sourceNumbers = (chapterId: string) => NUMBERED_SOURCES.filter((s) => s.chapter === chapterId);

export const sourceLine = (s: Source) => `${s.org}${s.year ? ` (${s.year})` : ''}`;
