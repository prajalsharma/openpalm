import type { CampaignCategory, CampaignDraft } from '@/types/domain';
import { formatAmount, parseTusd } from '@/lib/ui/format';

export interface MilestoneForm {
  title: string;
  description: string;
  allocation: string; // tUSD, human
  evidenceRequirements: string[];
  beneficiaryLabel: string;
}

export interface DraftForm {
  title: string;
  category: CampaignCategory | '';
  summary: string;
  problemStatement: string;
  description: string;
  coverImageUrl: string;
  deadline: string; // yyyy-mm-dd
  organizerName: string;
  organizerBio: string;
  faq: { question: string; answer: string }[];
  target: string; // tUSD, human
  budget: { item: string; amount: string; note: string }[];
  milestones: [MilestoneForm, MilestoneForm, MilestoneForm];
}

const emptyMilestone = (): MilestoneForm => ({ title: '', description: '', allocation: '', evidenceRequirements: [''], beneficiaryLabel: '' });

export function emptyForm(): DraftForm {
  return {
    title: '',
    category: '',
    summary: '',
    problemStatement: '',
    description: '',
    coverImageUrl: '',
    deadline: '',
    organizerName: '',
    organizerBio: '',
    faq: [],
    target: '',
    budget: [{ item: '', amount: '', note: '' }],
    milestones: [emptyMilestone(), emptyMilestone(), emptyMilestone()],
  };
}

const human = (base: string) => formatAmount(base, { precise: true }).replace(/,/g, '');

export function draftToForm(d: Partial<CampaignDraft>, base: DraftForm): DraftForm {
  const ms = d.milestones
    ? (d.milestones.map((m) => ({
        title: m.title,
        description: m.description,
        allocation: human(m.allocatedAmount),
        evidenceRequirements: m.evidenceRequirements.length ? m.evidenceRequirements : [''],
        beneficiaryLabel: m.beneficiaryLabel,
      })) as [MilestoneForm, MilestoneForm, MilestoneForm])
    : base.milestones;
  return {
    title: d.title ?? base.title,
    category: d.category ?? base.category,
    summary: d.summary ?? base.summary,
    problemStatement: d.problemStatement ?? base.problemStatement,
    description: d.description ?? base.description,
    coverImageUrl: d.coverImageUrl ?? base.coverImageUrl,
    deadline: d.deadline ? d.deadline.slice(0, 10) : base.deadline,
    organizerName: d.organizerName ?? base.organizerName,
    organizerBio: d.organizerBio ?? base.organizerBio,
    faq: d.faq ?? base.faq,
    target: d.targetAmount ? human(d.targetAmount) : base.target,
    budget: d.budget?.length ? d.budget.map((b) => ({ item: b.item, amount: human(b.amount), note: b.note ?? '' })) : base.budget,
    milestones: ms,
  };
}

/** Which form fields a draft fills, used to tag AI suggestions. */
export function fieldsIn(d: Partial<CampaignDraft>): string[] {
  const keys: string[] = [];
  const map: [keyof CampaignDraft, string][] = [
    ['title', 'title'], ['category', 'category'], ['summary', 'summary'], ['problemStatement', 'problemStatement'],
    ['description', 'description'], ['deadline', 'deadline'], ['organizerName', 'organizerName'], ['organizerBio', 'organizerBio'],
    ['targetAmount', 'target'], ['budget', 'budget'], ['faq', 'faq'],
  ];
  for (const [k, f] of map) if (d[k] !== undefined && d[k] !== '') keys.push(f);
  if (d.milestones) for (let i = 0; i < 3; i++) keys.push(`m${i}.title`, `m${i}.description`, `m${i}.allocation`, `m${i}.evidence`, `m${i}.beneficiary`);
  return keys;
}

/** Form -> CampaignDraft (base units). Returns null fields as empty strings; the schema check catches them. */
export function formToDraft(f: DraftForm): CampaignDraft {
  const amt = (s: string) => (parseTusd(s) ?? 0n).toString();
  const deadline = f.deadline ? new Date(`${f.deadline}T23:59:59Z`).toISOString() : '';
  return {
    title: f.title.trim(),
    category: (f.category || 'medical') as CampaignCategory,
    summary: f.summary.trim(),
    description: f.description.trim(),
    problemStatement: f.problemStatement.trim(),
    targetAmount: amt(f.target),
    deadline,
    budget: f.budget.filter((b) => b.item.trim() || b.amount.trim()).map((b) => ({ item: b.item.trim(), amount: amt(b.amount), ...(b.note.trim() ? { note: b.note.trim() } : {}) })),
    milestones: f.milestones.map((m, i) => ({
      position: i as 0 | 1 | 2,
      title: m.title.trim(),
      description: m.description.trim(),
      allocatedAmount: amt(m.allocation),
      evidenceRequirements: m.evidenceRequirements.map((r) => r.trim()).filter(Boolean),
      beneficiaryLabel: m.beneficiaryLabel.trim(),
    })) as CampaignDraft['milestones'],
    faq: f.faq.filter((q) => q.question.trim() && q.answer.trim()).map((q) => ({ question: q.question.trim(), answer: q.answer.trim() })),
    ...(f.coverImageUrl.trim() ? { coverImageUrl: f.coverImageUrl.trim() } : {}),
    organizerName: f.organizerName.trim(),
    organizerBio: f.organizerBio.trim(),
  };
}

export type Errors = Record<string, string>;

const need = (e: Errors, k: string, v: string, msg: string) => {
  if (!v.trim()) e[k] = msg;
};

export function sumTusd(values: string[]): bigint {
  return values.reduce((s, v) => s + (parseTusd(v) ?? 0n), 0n);
}

export function validateStep(step: number, f: DraftForm): Errors {
  const e: Errors = {};
  if (step === 0) {
    need(e, 'title', f.title, 'Add a title.');
    if (!f.category) e.category = 'Choose a category.';
    need(e, 'summary', f.summary, 'Add a one-paragraph summary.');
    need(e, 'problemStatement', f.problemStatement, 'Describe the need.');
    need(e, 'description', f.description, 'Add the full story.');
    if (f.coverImageUrl.trim() && !/^https:\/\/\S+$/.test(f.coverImageUrl.trim())) e.coverImageUrl = 'Use an https:// image link.';
    if (!f.deadline) e.deadline = 'Pick a funding deadline.';
    else if (new Date(`${f.deadline}T23:59:59Z`).getTime() < Date.now() + 86_400_000) e.deadline = 'Pick a date at least a day from now.';
  }
  if (step === 1) {
    need(e, 'organizerName', f.organizerName, 'Add your name or organization.');
    need(e, 'organizerBio', f.organizerBio, 'Tell supporters who you are.');
  }
  if (step === 2) {
    const t = parseTusd(f.target);
    if (t === null || t <= 0n) e.target = 'Enter a target in tUSD.';
  }
  if (step === 3) {
    f.budget.forEach((b, i) => {
      if (!b.item.trim() && !b.amount.trim()) return;
      if (!b.item.trim()) e[`budget.${i}.item`] = 'Name this line.';
      const a = parseTusd(b.amount);
      if (a === null || a <= 0n) e[`budget.${i}.amount`] = 'Enter an amount.';
    });
    if (!f.budget.some((b) => b.item.trim())) e.budget = 'Add at least one budget line.';
  }
  if (step === 4) {
    f.milestones.forEach((m, i) => {
      need(e, `m${i}.title`, m.title, 'Add a title.');
      need(e, `m${i}.description`, m.description, 'Describe what this milestone pays for.');
      const a = parseTusd(m.allocation);
      if (a === null || a <= 0n) e[`m${i}.allocation`] = 'Enter an amount above zero.';
    });
    const t = parseTusd(f.target) ?? 0n;
    const s = sumTusd(f.milestones.map((m) => m.allocation));
    if (!Object.keys(e).length && s !== t) e.milestones = `Milestones add up to ${formatAmount(s, { precise: true })} tUSD. They must equal the ${formatAmount(t, { precise: true })} tUSD target.`;
  }
  if (step === 5) {
    f.milestones.forEach((m, i) => {
      if (!m.evidenceRequirements.some((r) => r.trim())) e[`m${i}.evidence`] = 'List at least one document reviewers should see.';
    });
  }
  if (step === 6) {
    f.milestones.forEach((m, i) => need(e, `m${i}.beneficiary`, m.beneficiaryLabel, 'Name who receives this payout.'));
  }
  return e;
}

export const STEPS = ['Basics', 'Organiser', 'Target', 'Budget', 'Milestones', 'Evidence', 'Beneficiaries', 'Review'] as const;
