// Zod schemas mirroring the FROZEN AI-related domain types in src/types/domain.ts.
// Compile-time assertions at the bottom keep them in sync.

import { z } from 'zod';
import type {
  BudgetLine,
  CampaignCopilotResult,
  CampaignDraft,
  EvidenceSummaryResult,
  MilestoneDraft,
} from '@/types/domain';
import { AI_LIMITS } from './config';

/** Non-negative integer amount in base units, as a decimal string (bigint-safe). */
export const baseUnitAmountSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,38})$/, 'amount must be a non-negative integer string of base units');

export const campaignCategorySchema = z.enum(['medical', 'emergency', 'community', 'humanitarian']);

export const budgetLineSchema = z.object({
  item: z.string(),
  amount: baseUnitAmountSchema,
  note: z.string().optional(),
});

export const milestonePositionSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);

export const milestoneDraftSchema = z.object({
  position: milestonePositionSchema,
  title: z.string(),
  description: z.string(),
  allocatedAmount: baseUnitAmountSchema,
  evidenceRequirements: z.array(z.string()),
  beneficiaryLabel: z.string(),
});

export const faqItemSchema = z.object({ question: z.string(), answer: z.string() });

/** Shape-only draft schema (no cross-field checks). Exactly 3 milestones. */
export const campaignDraftShapeSchema = z.object({
  title: z.string(),
  category: campaignCategorySchema,
  summary: z.string(),
  description: z.string(),
  problemStatement: z.string(),
  targetAmount: baseUnitAmountSchema,
  deadline: z.string().datetime({ offset: true }),
  budget: z.array(budgetLineSchema),
  milestones: z.tuple([milestoneDraftSchema, milestoneDraftSchema, milestoneDraftSchema]),
  faq: z.array(faqItemSchema),
  coverImageUrl: z.string().optional(),
  organizerName: z.string(),
  organizerBio: z.string(),
});

export function sumAmounts(amounts: readonly string[]): bigint {
  return amounts.reduce((acc, a) => acc + BigInt(a), 0n);
}

/**
 * Full draft schema: shape + milestone positions 0,1,2 in order + milestone allocations
 * must sum exactly to targetAmount. Use this to validate a draft before submission.
 * The copilot does NOT silently fix a mismatch; it reports it in budgetAnalysis.
 */
const AMOUNT_RE = /^(0|[1-9]\d{0,38})$/;

export const campaignDraftSchema = campaignDraftShapeSchema.superRefine((d, ctx) => {
  // Shape issues (e.g. malformed amounts) are already reported; skip cross-field checks then.
  const amounts = [d.targetAmount, ...d.milestones.map((m) => m.allocatedAmount)];
  if (!amounts.every((a) => typeof a === 'string' && AMOUNT_RE.test(a))) return;
  d.milestones.forEach((m, i) => {
    if (m.position !== i) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['milestones', i, 'position'],
        message: `milestone at index ${i} must have position ${i}`,
      });
    }
  });
  const total = sumAmounts(d.milestones.map((m) => m.allocatedAmount));
  if (total !== BigInt(d.targetAmount)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['milestones'],
      message: `milestone allocations sum to ${total} but targetAmount is ${d.targetAmount}`,
    });
  }
});

export const budgetAnalysisSchema = z.object({
  consistent: z.boolean(),
  issues: z.array(z.string()),
});

/** Copilot result: the draft may be inconsistent, in which case budgetAnalysis.consistent is false. */
export const campaignCopilotResultSchema = z.object({
  draft: campaignDraftShapeSchema,
  budgetAnalysis: budgetAnalysisSchema,
  missingInformation: z.array(z.string()),
  qualitySuggestions: z.array(z.string()),
  advisory: z.literal(true),
  source: z.enum(['llm', 'fallback']),
});

export const evidenceSummaryResultSchema = z.object({
  summary: z.string(),
  matchedRequirements: z.array(
    z.object({
      requirement: z.string(),
      addressed: z.enum(['yes', 'partly', 'no']),
      note: z.string(),
    }),
  ),
  missingDocuments: z.array(z.string()),
  concerns: z.array(z.string()),
  disclaimer: z.string(),
  advisory: z.literal(true),
  source: z.enum(['llm', 'fallback']),
});

// ───────── Request bodies (routes) ─────────

const s = (max: number) => z.string().max(max);

/** Lenient partial draft the organizer may already have typed. Size-capped. */
export const partialDraftInputSchema = z
  .object({
    title: s(200),
    category: campaignCategorySchema,
    summary: s(2000),
    description: s(20_000),
    problemStatement: s(5000),
    targetAmount: baseUnitAmountSchema,
    deadline: s(64),
    budget: z
      .array(z.object({ item: s(300), amount: baseUnitAmountSchema, note: s(500).optional() }))
      .max(50),
    milestones: z
      .array(
        z
          .object({
            position: milestonePositionSchema,
            title: s(200),
            description: s(5000),
            allocatedAmount: baseUnitAmountSchema,
            evidenceRequirements: z.array(s(500)).max(AI_LIMITS.maxRequirements),
            beneficiaryLabel: s(200),
          })
          .partial(),
      )
      .max(3),
    faq: z.array(z.object({ question: s(500), answer: s(2000) })).max(20),
    coverImageUrl: s(2000),
    organizerName: s(200),
    organizerBio: s(3000),
  })
  .partial()
  .strict();

export type PartialDraftInput = z.infer<typeof partialDraftInputSchema>;

export const campaignDraftRequestSchema = z
  .object({
    prompt: z.string().trim().min(1, 'prompt is required').max(AI_LIMITS.promptMaxChars),
    current: partialDraftInputSchema.optional(),
  })
  .strict();

export const evidenceSummaryRequestSchema = z
  .object({
    evidenceId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/, 'invalid evidenceId'),
  })
  .strict();

// ───────── LLM output schemas (what the model returns; code fills the rest) ─────────

export const llmCopilotOutputSchema = z.object({
  title: z.string().min(1).max(200),
  category: campaignCategorySchema,
  summary: z.string().min(1),
  description: z.string().min(1),
  problemStatement: z.string().min(1),
  targetAmount: baseUnitAmountSchema,
  budget: z.array(z.object({ item: z.string(), amount: baseUnitAmountSchema, note: z.string() })),
  milestones: z
    .array(
      z.object({
        title: z.string().min(1),
        description: z.string(),
        allocatedAmount: baseUnitAmountSchema,
        evidenceRequirements: z.array(z.string()).min(1),
        beneficiaryLabel: z.string(),
      }),
    )
    .length(3, 'exactly 3 milestones are required'),
  faq: z.array(faqItemSchema),
  organizerBio: z.string(),
  missingInformation: z.array(z.string()),
  qualitySuggestions: z.array(z.string()),
});
export type LlmCopilotOutput = z.infer<typeof llmCopilotOutputSchema>;

export const llmEvidenceOutputSchema = z.object({
  summary: z.string().min(1),
  requirements: z.array(
    z.object({
      index: z.number().int().nonnegative(),
      addressed: z.enum(['yes', 'partly', 'no']),
      note: z.string(),
    }),
  ),
  missingDocuments: z.array(z.string()),
  concerns: z.array(z.string()),
});
export type LlmEvidenceOutput = z.infer<typeof llmEvidenceOutputSchema>;

/**
 * JSON Schemas sent as `output_config.format` (structured outputs). Hand-written to stay
 * inside the supported subset: every object has additionalProperties:false and all
 * properties required; no length/numeric constraints (enforced client-side by zod above).
 */
const str = { type: 'string' } as const;
const strArr = { type: 'array', items: str } as const;

export const LLM_COPILOT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'title',
    'category',
    'summary',
    'description',
    'problemStatement',
    'targetAmount',
    'budget',
    'milestones',
    'faq',
    'organizerBio',
    'missingInformation',
    'qualitySuggestions',
  ],
  properties: {
    title: str,
    category: { type: 'string', enum: ['medical', 'emergency', 'community', 'humanitarian'] },
    summary: str,
    description: str,
    problemStatement: str,
    targetAmount: { type: 'string', description: 'Integer tUSD base units, digits only' },
    budget: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['item', 'amount', 'note'],
        properties: { item: str, amount: str, note: str },
      },
    },
    milestones: {
      type: 'array',
      description: 'Exactly 3 milestones in order',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'description', 'allocatedAmount', 'evidenceRequirements', 'beneficiaryLabel'],
        properties: {
          title: str,
          description: str,
          allocatedAmount: str,
          evidenceRequirements: strArr,
          beneficiaryLabel: str,
        },
      },
    },
    faq: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['question', 'answer'],
        properties: { question: str, answer: str },
      },
    },
    organizerBio: str,
    missingInformation: strArr,
    qualitySuggestions: strArr,
  },
} as const;

export const LLM_EVIDENCE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'requirements', 'missingDocuments', 'concerns'],
  properties: {
    summary: str,
    requirements: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['index', 'addressed', 'note'],
        properties: {
          index: { type: 'integer' },
          addressed: { type: 'string', enum: ['yes', 'partly', 'no'] },
          note: str,
        },
      },
    },
    missingDocuments: strArr,
    concerns: strArr,
  },
} as const;

// ───────── Compile-time sync checks with the frozen domain types ─────────

type MutuallyAssignable<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const assertTrue = <T extends true>(_: T) => undefined;
assertTrue<MutuallyAssignable<z.infer<typeof budgetLineSchema>, BudgetLine>>(true);
assertTrue<MutuallyAssignable<z.infer<typeof milestoneDraftSchema>, MilestoneDraft>>(true);
assertTrue<MutuallyAssignable<z.infer<typeof campaignDraftShapeSchema>, CampaignDraft>>(true);
assertTrue<MutuallyAssignable<z.infer<typeof campaignDraftSchema>, CampaignDraft>>(true);
assertTrue<MutuallyAssignable<z.infer<typeof campaignCopilotResultSchema>, CampaignCopilotResult>>(true);
assertTrue<MutuallyAssignable<z.infer<typeof evidenceSummaryResultSchema>, EvidenceSummaryResult>>(true);
