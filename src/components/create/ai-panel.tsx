'use client';

import { Sparkles } from 'lucide-react';
import { useId, useState } from 'react';
import type { CampaignCopilotResult, CampaignDraft } from '@/types/domain';
import { apiFetch } from '@/lib/ui/api';
import { Button } from '@/components/ui/button';
import { Field, Textarea } from '@/components/ui/field';
import { Notice } from '@/components/ui/notice';

/** AI drafting help. Output is a suggestion only; the organizer edits every field. */
export function AiDraftPanel({ current, onApply }: { current: Partial<CampaignDraft>; onApply: (r: CampaignCopilotResult) => void }) {
  const id = useId();
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CampaignCopilotResult | null>(null);
  const [applied, setApplied] = useState(false);

  return (
    <section aria-labelledby={`${id}-h`} className="rounded-lg border border-line bg-surface p-5">
      <h2 id={`${id}-h`} className="flex items-center gap-2 text-md font-semibold text-ink">
        <Sparkles className="size-4 text-ink-2" aria-hidden /> Draft with AI
      </h2>
      <p className="mt-1 text-sm text-ink-2">Describe the campaign in your own words. You get a suggested draft to edit, not an approval.</p>
      <form
        className="mt-4 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!prompt.trim()) return setError('Write a few sentences first.');
          setBusy(true);
          setError(null);
          setApplied(false);
          const r = await apiFetch<CampaignCopilotResult>('/api/ai/campaign-draft', { method: 'POST', json: { prompt: prompt.trim().slice(0, 4000), current } });
          setBusy(false);
          if (r.ok) setResult(r.data);
          else setError(r.error.message);
        }}
      >
        <Field id={`${id}-prompt`} label="Your description" aside={<span className="text-sm tabular-nums text-ink-3">{prompt.length}/4000</span>}>
          <Textarea id={`${id}-prompt`} value={prompt} maxLength={4000} onChange={(e) => setPrompt(e.target.value)} rows={5} placeholder="Who needs help, what it costs, and how you'll prove the money was spent." />
        </Field>
        {error ? <Notice tone="danger" role="alert">{error}</Notice> : null}
        <Button type="submit" variant="secondary" className="w-full" loading={busy}>
          {busy ? 'Drafting…' : result ? 'Draft again' : 'Suggest a draft'}
        </Button>
      </form>

      {result ? (
        <div className="enter mt-5 space-y-4 border-t border-line pt-5" aria-live="polite">
          <p className="text-sm text-ink-2">
            <span className="font-medium text-pending-ink">AI suggestion</span>
            {result.source === 'fallback' ? ' · made from a template because the AI service is unavailable' : ''}. Check every figure before you submit.
          </p>
          <p className="text-base font-medium text-ink">{result.draft.title || 'Untitled draft'}</p>

          {!result.budgetAnalysis.consistent || result.budgetAnalysis.issues.length ? (
            <List title="Budget issues" items={result.budgetAnalysis.issues.length ? result.budgetAnalysis.issues : ['The numbers do not add up yet.']} tone="pending" />
          ) : null}
          {result.missingInformation.length ? <List title="Missing information" items={result.missingInformation} /> : null}
          {result.qualitySuggestions.length ? <List title="Suggestions" items={result.qualitySuggestions} /> : null}

          {applied ? (
            <Notice tone="success" role="status">Draft copied into the form. Fields marked AI suggestion are waiting for your check.</Notice>
          ) : (
            <Button
              className="w-full"
              onClick={() => {
                onApply(result);
                setApplied(true);
              }}
            >
              Use this draft
            </Button>
          )}
        </div>
      ) : null}
    </section>
  );
}

function List({ title, items, tone }: { title: string; items: string[]; tone?: 'pending' }) {
  return (
    <div>
      <p className={tone === 'pending' ? 'text-sm font-medium text-pending-ink' : 'text-sm font-medium text-ink'}>{title}</p>
      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink-2">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}

export function AiTag() {
  return <span className="text-sm font-medium text-pending-ink">AI suggestion</span>;
}
