'use client';

import { ArrowLeft, ArrowRight, Check, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Campaign, CampaignCopilotResult } from '@/types/domain';
import { campaignDraftSchema } from '@/lib/ai/schemas';
import { apiFetch } from '@/lib/ui/api';
import { Button, ButtonLink } from '@/components/ui/button';
import { Field, Input, Select, Textarea, describedBy } from '@/components/ui/field';
import { Notice } from '@/components/ui/notice';
import { ProgressBar } from '@/components/ui/progress';
import { BudgetTable } from '@/components/campaign/budget-table';
import { CATEGORIES, categoryLabel } from '@/lib/ui/labels';
import { formatAmount, formatDate, TUSD_DISCLAIMER, TUSD_SYMBOL } from '@/lib/ui/format';
import { cn } from '@/lib/ui/cn';
import { AiDraftPanel, AiTag } from './ai-panel';
import { draftToForm, emptyForm, fieldsIn, formToDraft, STEPS, sumTusd, validateStep, type DraftForm, type Errors } from './model';

const STORAGE_KEY = 'openpalm:create-draft:v1';

type Submit = { phase: 'idle' } | { phase: 'saving' | 'submitting' } | { phase: 'saved' } | { phase: 'submitted'; campaign: Campaign } | { phase: 'error'; message: string; issues?: string[] };

export function CreateWizard() {
  const uid = useId();
  const [form, setForm] = useState<DraftForm>(emptyForm);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [ai, setAi] = useState<Set<string>>(new Set());
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [submit, setSubmit] = useState<Submit>({ phase: 'idle' });
  const headingRef = useRef<HTMLHeadingElement>(null);
  const restored = useRef(false);

  // Restore an unsent draft from this browser (convenience only).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { form: DraftForm; campaignId: string | null };
        if (saved.form?.milestones?.length === 3) setForm(saved.form);
        if (saved.campaignId) setCampaignId(saved.campaignId);
      }
    } catch {
      /* storage unavailable */
    }
    restored.current = true;
  }, []);

  useEffect(() => {
    if (!restored.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ form, campaignId }));
    } catch {
      /* storage unavailable */
    }
  }, [form, campaignId]);

  const set = <K extends keyof DraftForm>(key: K, value: DraftForm[K], aiKey: string = key) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (ai.has(aiKey)) setAi((s) => new Set([...s].filter((k) => k !== aiKey)));
    if (errors[aiKey]) setErrors(({ [aiKey]: _, ...rest }) => rest);
  };

  const setMilestone = (i: number, patch: Partial<DraftForm['milestones'][number]>, aiKey: string) => {
    setForm((f) => {
      const ms = [...f.milestones] as DraftForm['milestones'];
      ms[i] = { ...ms[i]!, ...patch };
      return { ...f, milestones: ms };
    });
    if (ai.has(aiKey)) setAi((s) => new Set([...s].filter((k) => k !== aiKey)));
    if (errors[aiKey] || errors.milestones) setErrors(({ [aiKey]: _a, milestones: _m, ...rest }) => rest);
  };

  const go = (to: number) => {
    setStep(to);
    setReached((r) => Math.max(r, to));
    setSubmit((s) => (s.phase === 'error' || s.phase === 'saved' ? { phase: 'idle' } : s));
    requestAnimationFrame(() => {
      headingRef.current?.focus();
      headingRef.current?.scrollIntoView({ block: 'nearest' });
    });
  };

  const next = () => {
    const e = validateStep(step, form);
    setErrors(e);
    if (Object.keys(e).length) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    go(step + 1);
  };

  const applyAi = (r: CampaignCopilotResult) => {
    setForm((f) => draftToForm(r.draft, f));
    setAi(new Set(fieldsIn(r.draft)));
    setErrors({});
  };

  const tag = (k: string) => (ai.has(k) ? <AiTag /> : null);
  const err = (k: string) => errors[k] ?? null;
  const fid = (k: string) => `${uid}-${k.replace(/\./g, '-')}`;
  const ctrl = (k: string, hint?: unknown) => ({
    id: fid(k),
    'aria-invalid': errors[k] ? (true as const) : undefined,
    'aria-describedby': describedBy(fid(k), { hint, error: errors[k] }),
  });

  const draft = useMemo(() => formToDraft(form), [form]);
  const targetBase = useMemo(() => BigInt(draft.targetAmount || '0'), [draft.targetAmount]);
  const msSum = sumTusd(form.milestones.map((m) => m.allocation));
  const budgetSum = sumTusd(form.budget.map((b) => b.amount));

  async function save(andSubmit: boolean) {
    const parsed = campaignDraftSchema.safeParse(draft);
    if (andSubmit && !parsed.success) {
      setSubmit({ phase: 'error', message: 'Some details are missing or do not add up.', issues: parsed.error.issues.map((i) => humanIssue(i.path, i.message)) });
      return;
    }
    setSubmit({ phase: andSubmit ? 'submitting' : 'saving' });
    let id = campaignId;
    if (!id) {
      const r = await apiFetch<{ campaign: Campaign }>('/api/campaigns', { method: 'POST', json: draft });
      if (!r.ok) return setSubmit({ phase: 'error', message: r.error.message });
      id = r.data.campaign.id;
      setCampaignId(id);
    } else {
      const r = await apiFetch<{ campaign: Campaign }>(`/api/campaigns/${id}`, { method: 'PATCH', json: draft });
      if (!r.ok) return setSubmit({ phase: 'error', message: r.error.message });
    }
    if (!andSubmit) return setSubmit({ phase: 'saved' });
    const s = await apiFetch<{ campaign: Campaign }>(`/api/campaigns/${id}/submit`, { method: 'POST' });
    if (!s.ok) return setSubmit({ phase: 'error', message: s.error.message });
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    setSubmit({ phase: 'submitted', campaign: s.data.campaign });
  }

  if (submit.phase === 'submitted') return <Submitted campaign={submit.campaign} />;

  const busy = submit.phase === 'saving' || submit.phase === 'submitting';

  return (
    <div className="grid gap-10 lg:grid-cols-[11rem_minmax(0,1fr)_19rem] lg:gap-10">
      {/* Step list (desktop) */}
      <nav aria-label="Steps" className="hidden lg:block">
        <ol className="sticky top-24 space-y-1">
          {STEPS.map((label, i) => {
            const done = i < step;
            const current = i === step;
            const can = i <= reached;
            return (
              <li key={label}>
                <button
                  type="button"
                  disabled={!can || busy}
                  onClick={() => go(i)}
                  aria-current={current ? 'step' : undefined}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-base transition-colors',
                    current ? 'font-medium text-ink' : can ? 'text-ink-2 hover:bg-sunken hover:text-ink' : 'text-ink-3',
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded-full border text-sm font-semibold tabular-nums',
                      done ? 'border-accent bg-accent text-on-accent' : current ? 'border-ink text-ink' : 'border-line-strong',
                    )}
                  >
                    {done ? <Check className="size-3" /> : i + 1}
                  </span>
                  {label}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="min-w-0">
        {/* Step indicator (mobile) */}
        <div className="mb-6 lg:hidden">
          <p className="flex items-baseline justify-between text-sm text-ink-2">
            <span>
              Step {step + 1} of {STEPS.length}
            </span>
            <a href="#ai-draft" className="font-medium text-accent-ink underline-offset-4 hover:underline">
              Draft with AI
            </a>
          </p>
          <ProgressBar className="mt-2" value={((step + 1) / STEPS.length) * 100} label="Wizard progress" />
        </div>

        <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold focus:outline-none">
          {STEP_TITLES[step]}
        </h2>
        <p className="mt-1.5 max-w-prose text-base text-ink-2">{STEP_HINTS[step]}</p>

        <form
          noValidate
          className="mt-8 space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (step < STEPS.length - 1) next();
            else void save(true);
          }}
        >
          {step === 0 ? (
            <>
              <Field id={fid('title')} label="Title" error={err('title')} aside={tag('title')}>
                <Input {...ctrl('title')} value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={120} />
              </Field>
              <Field id={fid('category')} label="Category" error={err('category')} aside={tag('category')}>
                <Select {...ctrl('category')} value={form.category} onChange={(e) => set('category', e.target.value as DraftForm['category'])}>
                  <option value="" disabled>
                    Choose one
                  </option>
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id={fid('summary')} label="Summary" hint="One paragraph shown on campaign lists." error={err('summary')} aside={tag('summary')}>
                <Textarea {...ctrl('summary', true)} rows={3} value={form.summary} onChange={(e) => set('summary', e.target.value)} maxLength={600} />
              </Field>
              <Field id={fid('problemStatement')} label="The need" hint="What problem does this money solve?" error={err('problemStatement')} aside={tag('problemStatement')}>
                <Textarea {...ctrl('problemStatement', true)} rows={4} value={form.problemStatement} onChange={(e) => set('problemStatement', e.target.value)} />
              </Field>
              <Field id={fid('description')} label="Full story" hint="Leave a blank line between paragraphs." error={err('description')} aside={tag('description')}>
                <Textarea {...ctrl('description', true)} rows={8} value={form.description} onChange={(e) => set('description', e.target.value)} />
              </Field>
              <div className="grid gap-6">
                <Field id={fid('deadline')} label="Funding deadline" error={err('deadline')} aside={tag('deadline')} className="sm:max-w-64">
                  <Input {...ctrl('deadline')} type="date" value={form.deadline} onChange={(e) => set('deadline', e.target.value)} />
                </Field>
                <Field id={fid('coverImageUrl')} label="Cover image link" hint="Optional. An https:// link to a landscape photo." error={err('coverImageUrl')}>
                  <Input {...ctrl('coverImageUrl', true)} type="url" inputMode="url" placeholder="https://" value={form.coverImageUrl} onChange={(e) => set('coverImageUrl', e.target.value)} />
                </Field>
              </div>
            </>
          ) : null}

          {step === 1 ? (
            <>
              <Field id={fid('organizerName')} label="Organizer name" hint="You or the organization running this campaign." error={err('organizerName')} aside={tag('organizerName')}>
                <Input {...ctrl('organizerName', true)} value={form.organizerName} onChange={(e) => set('organizerName', e.target.value)} autoComplete="organization" />
              </Field>
              <Field id={fid('organizerBio')} label="About the organizer" hint="Your connection to the cause and any relevant experience." error={err('organizerBio')} aside={tag('organizerBio')}>
                <Textarea {...ctrl('organizerBio', true)} rows={5} value={form.organizerBio} onChange={(e) => set('organizerBio', e.target.value)} />
              </Field>
              <fieldset className="space-y-4">
                <legend className="text-sm font-medium text-ink">
                  Questions supporters may ask <span className="font-normal text-ink-2">(optional)</span> {tag('faq')}
                </legend>
                {form.faq.map((q, i) => (
                  <div key={i} className="space-y-3 rounded-md border border-line p-4">
                    <Field id={fid(`faq.${i}.q`)} label={`Question ${i + 1}`}>
                      <Input id={fid(`faq.${i}.q`)} value={q.question} onChange={(e) => set('faq', form.faq.map((x, j) => (j === i ? { ...x, question: e.target.value } : x)), 'faq')} />
                    </Field>
                    <Field id={fid(`faq.${i}.a`)} label="Answer">
                      <Textarea id={fid(`faq.${i}.a`)} rows={3} value={q.answer} onChange={(e) => set('faq', form.faq.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)), 'faq')} />
                    </Field>
                    <Button size="sm" variant="ghost" onClick={() => set('faq', form.faq.filter((_, j) => j !== i), 'faq')}>
                      <Trash2 aria-hidden /> Remove question
                    </Button>
                  </div>
                ))}
                <Button size="sm" variant="secondary" onClick={() => set('faq', [...form.faq, { question: '', answer: '' }], 'faq')}>
                  <Plus aria-hidden /> Add a question
                </Button>
              </fieldset>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <Field id={fid('target')} label="Funding target" error={err('target')} aside={tag('target')}>
                <AmountInput {...ctrl('target')} value={form.target} onChange={(v) => set('target', v)} large />
              </Field>
              <div>
                <p className="text-sm font-medium text-ink">Asset</p>
                <div className="mt-1.5 flex items-center justify-between rounded-md border border-line bg-sunken px-3.5 py-3">
                  <span className="text-base font-medium text-ink">{TUSD_SYMBOL}</span>
                  <span className="text-sm text-ink-2">Test token, no monetary value</span>
                </div>
                <p className="mt-2 text-sm text-ink-2">OpenPalm runs on a test network. {TUSD_DISCLAIMER}</p>
              </div>
            </>
          ) : null}

          {step === 3 ? (
            <>
              {tag('budget') ? <p>{tag('budget')}</p> : null}
              <div className="space-y-3">
                {form.budget.map((b, i) => (
                  <div key={i} className="grid gap-3 rounded-md border border-line p-4 sm:grid-cols-[1fr_10rem]">
                    <Field id={fid(`budget.${i}.item`)} label="Item" error={err(`budget.${i}.item`)}>
                      <Input {...ctrl(`budget.${i}.item`)} value={b.item} onChange={(e) => set('budget', form.budget.map((x, j) => (j === i ? { ...x, item: e.target.value } : x)), 'budget')} />
                    </Field>
                    <Field id={fid(`budget.${i}.amount`)} label="Amount" error={err(`budget.${i}.amount`)}>
                      <AmountInput {...ctrl(`budget.${i}.amount`)} value={b.amount} onChange={(v) => set('budget', form.budget.map((x, j) => (j === i ? { ...x, amount: v } : x)), 'budget')} />
                    </Field>
                    <Field id={fid(`budget.${i}.note`)} label="Note" className="sm:col-span-2">
                      <Input id={fid(`budget.${i}.note`)} placeholder="Optional, e.g. supplier quote attached" value={b.note} onChange={(e) => set('budget', form.budget.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)), 'budget')} />
                    </Field>
                    {form.budget.length > 1 ? (
                      <div className="sm:col-span-2">
                        <Button size="sm" variant="ghost" onClick={() => set('budget', form.budget.filter((_, j) => j !== i), 'budget')}>
                          <Trash2 aria-hidden /> Remove line
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
              <Button size="sm" variant="secondary" onClick={() => set('budget', [...form.budget, { item: '', amount: '', note: '' }], 'budget')}>
                <Plus aria-hidden /> Add a line
              </Button>
              {err('budget') ? <p className="text-sm text-danger-ink" role="alert">{err('budget')}</p> : null}
              <SumLine label="Budget total" sum={budgetSum} target={targetBase} soft />
            </>
          ) : null}

          {step === 4 ? (
            <>
              {form.milestones.map((m, i) => (
                <fieldset key={i} className="space-y-4 rounded-lg border border-line p-5">
                  <legend className="px-1 text-base font-semibold text-ink">Milestone {i + 1}</legend>
                  <Field id={fid(`m${i}.title`)} label="Title" error={err(`m${i}.title`)} aside={tag(`m${i}.title`)}>
                    <Input {...ctrl(`m${i}.title`)} value={m.title} onChange={(e) => setMilestone(i, { title: e.target.value }, `m${i}.title`)} />
                  </Field>
                  <Field id={fid(`m${i}.description`)} label="What it pays for" error={err(`m${i}.description`)} aside={tag(`m${i}.description`)}>
                    <Textarea {...ctrl(`m${i}.description`)} rows={3} value={m.description} onChange={(e) => setMilestone(i, { description: e.target.value }, `m${i}.description`)} />
                  </Field>
                  <Field id={fid(`m${i}.allocation`)} label="Amount" error={err(`m${i}.allocation`)} aside={tag(`m${i}.allocation`)} className="sm:max-w-60">
                    <AmountInput {...ctrl(`m${i}.allocation`)} value={m.allocation} onChange={(v) => setMilestone(i, { allocation: v }, `m${i}.allocation`)} />
                  </Field>
                </fieldset>
              ))}
              <SumLine label="Milestones total" sum={msSum} target={targetBase} />
              {err('milestones') ? <Notice tone="danger" role="alert">{err('milestones')}</Notice> : null}
            </>
          ) : null}

          {step === 5
            ? form.milestones.map((m, i) => (
                <fieldset key={i} className="space-y-3">
                  <legend className="flex w-full items-baseline justify-between gap-3 text-base font-semibold text-ink">
                    <span>
                      {i + 1}. {m.title || `Milestone ${i + 1}`}
                    </span>
                    {tag(`m${i}.evidence`)}
                  </legend>
                  {m.evidenceRequirements.map((r, j) => (
                    <div key={j} className="flex gap-2">
                      <label htmlFor={fid(`m${i}.req.${j}`)} className="sr-only">
                        Requirement {j + 1}
                      </label>
                      <Input
                        id={fid(`m${i}.req.${j}`)}
                        value={r}
                        placeholder="e.g. Itemized hospital invoice"
                        aria-invalid={j === 0 && errors[`m${i}.evidence`] ? true : undefined}
                        aria-describedby={j === 0 && errors[`m${i}.evidence`] ? `${fid(`m${i}.evidence`)}-error` : undefined}
                        onChange={(e) =>
                          setMilestone(i, { evidenceRequirements: m.evidenceRequirements.map((x, k) => (k === j ? e.target.value : x)) }, `m${i}.evidence`)
                        }
                      />
                      {m.evidenceRequirements.length > 1 ? (
                        <Button
                          variant="ghost"
                          className="w-10 shrink-0 px-0"
                          aria-label={`Remove requirement ${j + 1}`}
                          onClick={() => setMilestone(i, { evidenceRequirements: m.evidenceRequirements.filter((_, k) => k !== j) }, `m${i}.evidence`)}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      ) : null}
                    </div>
                  ))}
                  {err(`m${i}.evidence`) ? (
                    <p id={`${fid(`m${i}.evidence`)}-error`} className="text-sm text-danger-ink" role="alert">
                      {err(`m${i}.evidence`)}
                    </p>
                  ) : null}
                  <Button size="sm" variant="ghost" onClick={() => setMilestone(i, { evidenceRequirements: [...m.evidenceRequirements, ''] }, `m${i}.evidence`)}>
                    <Plus aria-hidden /> Add requirement
                  </Button>
                </fieldset>
              ))
            : null}

          {step === 6 ? (
            <>
              {form.milestones.map((m, i) => (
                <Field
                  key={i}
                  id={fid(`m${i}.beneficiary`)}
                  label={`${i + 1}. ${m.title || `Milestone ${i + 1}`}`}
                  hint={`${formatAmount(BigInt(draft.milestones[i]!.allocatedAmount || '0'))} ${TUSD_SYMBOL} goes to:`}
                  error={err(`m${i}.beneficiary`)}
                  aside={tag(`m${i}.beneficiary`)}
                >
                  <Input {...ctrl(`m${i}.beneficiary`, true)} placeholder="e.g. Northside Clinic billing office" value={m.beneficiaryLabel} onChange={(e) => setMilestone(i, { beneficiaryLabel: e.target.value }, `m${i}.beneficiary`)} />
                </Field>
              ))}
              <Notice title="Sensitive beneficiary? Keep their details private.">
                The name above is public. If the person could be harmed by being identified (medical need, a survivor of violence, someone at risk), use a neutral label such as &ldquo;Patient, St. Nicholas Hospital&rdquo; and put their details in the evidence. Evidence files open only for the three named reviewers. The public sees that the reviewers checked it and a fingerprint of the file, never the file itself.
              </Notice>
            </>
          ) : null}

          {step === 7 ? <Preview form={form} draft={draft} aiCount={ai.size} /> : null}

          {submit.phase === 'error' ? (
            <Notice tone="danger" role="alert" title={submit.message}>
              {submit.issues?.length ? (
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {submit.issues.slice(0, 8).map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              ) : null}
            </Notice>
          ) : null}
          {submit.phase === 'saved' ? <Notice tone="success" role="status">Draft saved to your account.</Notice> : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
            <div>
              {step > 0 ? (
                <Button variant="ghost" onClick={() => go(step - 1)} disabled={busy}>
                  <ArrowLeft aria-hidden /> Back
                </Button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {step === STEPS.length - 1 ? (
                <Button variant="secondary" onClick={() => void save(false)} loading={submit.phase === 'saving'} disabled={busy}>
                  Save draft
                </Button>
              ) : null}
              <Button type="submit" loading={submit.phase === 'submitting'} disabled={busy}>
                {step === STEPS.length - 1 ? 'Submit for review' : 'Continue'}
                {step < STEPS.length - 1 ? <ArrowRight aria-hidden /> : null}
              </Button>
            </div>
          </div>
        </form>
      </div>

      <aside id="ai-draft" className="scroll-mt-20 lg:sticky lg:top-24 lg:self-start" aria-label="AI drafting help">
        <AiDraftPanel current={draft} onApply={applyAi} />
      </aside>
    </div>
  );
}

const STEP_TITLES = [
  'Tell supporters what this is for',
  'Who is organising',
  'How much you need',
  'Budget',
  'Three milestones',
  'Evidence for each milestone',
  'Who gets paid',
  'Review and submit',
];

const STEP_HINTS = [
  'Be specific. Reviewers check every claim against your evidence later.',
  'Supporters see this next to the campaign. An admin verifies organisers before anything goes live.',
  'The target is fixed on chain when the campaign goes live.',
  'Break the target into costs. Supporters see this table on the campaign page.',
  'Reviewers check these in order. The three amounts must add up to your target exactly.',
  'Reviewers approve a milestone only when these documents are provided.',
  'Name who the money is for. Keep sensitive people private: their details go in the reviewer-only evidence.',
  'An admin reviews your campaign before it goes live. You can still edit it if they ask for changes.',
];

function AmountInput({
  value,
  onChange,
  large,
  ...rest
}: { value: string; onChange: (v: string) => void; large?: boolean; id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) {
  return (
    <div className="relative">
      <Input
        {...rest}
        inputMode="decimal"
        autoComplete="off"
        placeholder="0.00"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ''))}
        className={cn('pr-16 tabular-nums', large && 'h-12 text-lg')}
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-2">{TUSD_SYMBOL}</span>
    </div>
  );
}

function SumLine({ label, sum, target, soft }: { label: string; sum: bigint; target: bigint; soft?: boolean }) {
  const ok = sum === target;
  return (
    <p className={cn('flex flex-wrap items-baseline justify-between gap-2 rounded-md px-3.5 py-3 text-base', ok ? 'bg-accent-soft' : soft ? 'bg-sunken' : 'bg-pending-soft')} aria-live="polite">
      <span className="text-ink-2">{label}</span>
      <span className="tabular-nums text-ink">
        <span className="font-semibold">{formatAmount(sum, { precise: true })}</span> of {formatAmount(target, { precise: true })} {TUSD_SYMBOL}
        {ok ? <span className="ml-2 text-accent-ink">Matches</span> : <span className={cn('ml-2', soft ? 'text-ink-2' : 'text-pending-ink')}>{sum > target ? 'Over' : 'Under'} by {formatAmount(sum > target ? sum - target : target - sum, { precise: true })}</span>}
      </span>
    </p>
  );
}

function Preview({ form, draft, aiCount }: { form: DraftForm; draft: ReturnType<typeof formToDraft>; aiCount: number }) {
  return (
    <div className="space-y-8">
      {aiCount > 0 ? (
        <Notice tone="pending" title={`${aiCount} field${aiCount === 1 ? ' still holds' : 's still hold'} an unedited AI suggestion.`}>
          Check them before you submit. Reviewers hold you to every figure.
        </Notice>
      ) : null}
      <PreviewBlock title="Basics">
        <p className="text-lg font-semibold text-ink">{draft.title || 'Untitled'}</p>
        <p className="mt-1 text-sm text-ink-2">
          {form.category ? categoryLabel(form.category) : 'No category'} · deadline {draft.deadline ? formatDate(draft.deadline) : 'not set'}
        </p>
        <p className="mt-3 text-base text-ink-2">{draft.summary}</p>
      </PreviewBlock>
      <PreviewBlock title="Organiser">
        <p className="text-base font-medium text-ink">{draft.organizerName}</p>
        <p className="mt-1 text-base text-ink-2">{draft.organizerBio}</p>
      </PreviewBlock>
      <PreviewBlock title="Target and budget">
        <p className="mb-4 text-base text-ink">
          <span className="text-xl font-semibold tabular-nums">{formatAmount(draft.targetAmount)}</span> {TUSD_SYMBOL}
        </p>
        {draft.budget.length ? <BudgetTable lines={draft.budget} target={draft.targetAmount} /> : <p className="text-base text-ink-2">No budget lines.</p>}
      </PreviewBlock>
      <PreviewBlock title="Milestones">
        <ol className="divide-y divide-line border-y border-line">
          {draft.milestones.map((m) => (
            <li key={m.position} className="py-4">
              <p className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-base font-medium text-ink">
                  {m.position + 1}. {m.title}
                </span>
                <span className="tabular-nums text-ink">
                  {formatAmount(m.allocatedAmount)} {TUSD_SYMBOL}
                </span>
              </p>
              <p className="mt-1 text-base text-ink-2">{m.description}</p>
              <p className="mt-2 text-sm text-ink-2">
                Paid to <span className="text-ink">{m.beneficiaryLabel || 'not set'}</span> · evidence: {m.evidenceRequirements.join('; ') || 'none listed'}
              </p>
            </li>
          ))}
        </ol>
      </PreviewBlock>
    </div>
  );
}

function PreviewBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-3 text-sm font-medium text-ink-2">{title}</h3>
      {children}
    </section>
  );
}

function Submitted({ campaign }: { campaign: Campaign }) {
  return (
    <div className="enter mx-auto max-w-xl py-6">
      <CheckCircle2 className="size-6 text-accent-ink" aria-hidden />
      <h2 className="mt-4 text-xl font-semibold">Submitted for review</h2>
      <p className="mt-2 text-md text-ink-2">&ldquo;{campaign.title}&rdquo; is with the OpenPalm team. Here is what happens next:</p>
      <ol className="mt-6 space-y-3 text-base text-ink-2">
        <li><span className="font-medium text-ink">1. Review.</span> An admin checks your plan and verifies you as an organiser.</li>
        <li><span className="font-medium text-ink">2. Keys.</span> You, three reviewers and each recipient register a key for this campaign.</li>
        <li><span className="font-medium text-ink">3. Go live.</span> The campaign&apos;s terms are written on chain and pledges open.</li>
      </ol>
      <ButtonLink href="/dashboard" className="mt-8">
        Go to your dashboard
      </ButtonLink>
    </div>
  );
}

function humanIssue(path: (string | number)[], message: string): string {
  const p = path.join('.');
  if (p.startsWith('milestones') && /sum/.test(message)) return 'Milestone amounts must add up to the target.';
  if (p === 'deadline') return 'Set a funding deadline.';
  if (p.startsWith('milestones.')) return `Milestone ${Number(path[1]) + 1}: check ${String(path[2] ?? 'its details')}.`;
  return `${p || 'Draft'}: ${message}`;
}
