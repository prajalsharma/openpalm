// zod schemas for every Agent 2 endpoint (docs/API.md).
import { z } from 'zod';
import type { CampaignDraft } from '@/types/domain';

export const MAX_UINT128 = (1n << 128n) - 1n;

export const hex32 = z
  .string()
  .transform((s) => s.trim().toLowerCase().replace(/^0x/, ''))
  .pipe(z.string().regex(/^[0-9a-f]{64}$/, 'must be 32 bytes of hex'));

export const uuid = z.string().uuid();

const BASE_UNITS_RE = /^(0|[1-9][0-9]{0,38})$/;

/** BigInt of a base-units string, or null if malformed (zod runs refinements even after a regex failure). */
export function toBigOrNull(s: unknown): bigint | null {
  return typeof s === 'string' && BASE_UNITS_RE.test(s) ? BigInt(s) : null;
}

export const baseUnits = z
  .string()
  .regex(BASE_UNITS_RE, 'must be a whole number of base units')
  .refine((s) => (toBigOrNull(s) ?? 0n) <= MAX_UINT128, 'amount is too large');

export const positiveBaseUnits = baseUnits.refine((s) => (toBigOrNull(s) ?? 1n) > 0n, 'must be greater than zero');

export const position = z.union([z.literal(0), z.literal(1), z.literal(2)]);
export const positionParam = z.coerce.number().int().min(0).max(2).pipe(position);

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const categorySchema = z.enum(['medical', 'emergency', 'community', 'humanitarian']);

export const milestoneDraftSchema = z.object({
  position,
  title: text(1, 120),
  description: text(0, 5000),
  allocatedAmount: positiveBaseUnits,
  evidenceRequirements: z.array(text(1, 300)).max(20),
  beneficiaryLabel: text(0, 120),
});

const MIN_DEADLINE_LEAD_MS = 60 * 60 * 1000; // at least 1 hour in the future
const MAX_DEADLINE_LEAD_MS = 366 * 24 * 60 * 60 * 1000;

const campaignDraftObject = z.object({
  title: text(3, 120),
  category: categorySchema,
  summary: text(1, 600),
  description: text(0, 20000),
  problemStatement: text(0, 5000),
  targetAmount: positiveBaseUnits,
  deadline: z.string().datetime({ offset: true }),
  budget: z.array(z.object({ item: text(1, 120), amount: baseUnits, note: text(0, 500).optional() })).max(50),
  milestones: z.tuple([milestoneDraftSchema, milestoneDraftSchema, milestoneDraftSchema]),
  faq: z.array(z.object({ question: text(1, 300), answer: text(1, 2000) })).max(20),
  coverImageUrl: z.string().url().max(2048).startsWith('https://').optional(),
  organizerName: text(1, 120),
  organizerBio: text(0, 2000),
});

/** Cross-field rules that the contract constructor also enforces. */
export function checkDraftInvariants(d: z.infer<typeof campaignDraftObject>, ctx: z.RefinementCtx, now = Date.now()) {
  if (!Array.isArray(d.milestones)) return;
  d.milestones.forEach((m, i) => {
    if (m && m.position !== i) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['milestones', i, 'position'], message: `must be ${i}` });
    }
  });
  const parts = d.milestones.map((m) => toBigOrNull(m?.allocatedAmount));
  const target = toBigOrNull(d.targetAmount);
  const sum = parts.every((x): x is bigint => x !== null) ? parts.reduce((a, b) => a + b, 0n) : null;
  if (sum !== null && target !== null && sum !== target) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['milestones'],
      message: 'milestone allocations must add up to the target amount',
    });
  }
  const t = Date.parse(d.deadline);
  if (!(t > now + MIN_DEADLINE_LEAD_MS)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['deadline'], message: 'must be at least one hour from now' });
  } else if (t > now + MAX_DEADLINE_LEAD_MS) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['deadline'], message: 'must be within a year' });
  }
}

export const campaignDraftSchema: z.ZodType<CampaignDraft, z.ZodTypeDef, unknown> = campaignDraftObject.superRefine(
  (d, ctx) => checkDraftInvariants(d, ctx),
) as unknown as z.ZodType<CampaignDraft, z.ZodTypeDef, unknown>;

/** PATCH: any subset of draft fields; merged with the stored draft and re-validated in full. */
export const campaignDraftPatchSchema = campaignDraftObject
  .partial()
  .strict()
  .refine((o) => Object.keys(o).length > 0, 'nothing to update');

export const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: categorySchema.optional(),
  sort: z.enum(['featured', 'newest', 'ending_soon']).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(12),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

export const reviewDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject', 'request_changes']),
    note: text(0, 2000).optional(),
    reviewerProfileIds: z.tuple([uuid, uuid, uuid]).optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    if (b.decision === 'approve') {
      if (!b.reviewerProfileIds) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['reviewerProfileIds'], message: 'three reviewers are required' });
      } else if (new Set(b.reviewerProfileIds).size !== 3) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['reviewerProfileIds'], message: 'reviewers must be three different people' });
      }
    }
    if ((b.decision === 'reject' || b.decision === 'request_changes') && !b.note) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['note'], message: 'a note is required' });
    }
  });

export const registerKeySchema = z
  .object({
    role: z.enum(['organizer', 'admin', 'reviewer', 'beneficiary']),
    slot: position.optional(),
    publicKey: hex32,
  })
  .strict()
  .superRefine((b, ctx) => {
    const needsSlot = b.role === 'reviewer' || b.role === 'beneficiary';
    if (needsSlot && b.slot === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['slot'], message: 'slot is required for this role' });
    }
    if (!needsSlot && b.slot !== undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['slot'], message: 'slot is not used for this role' });
    }
  });

export const deploymentSchema = z.object({ contractAddress: hex32, txHash: hex32 }).strict();
export const suspendSchema = z.object({ reason: text(3, 2000) }).strict();
export const beneficiarySchema = z.object({ beneficiaryProfileId: uuid }).strict();
export const evidenceCommittedSchema = z.object({ txHash: hex32 }).strict();

export const circuitNameSchema = z.enum([
  'deploy',
  'mint',
  'submitContribution',
  'finalizeFunding',
  'submitMilestoneEvidence',
  'approveMilestone',
  'rejectMilestone',
  'claimMilestoneCoin',
  'refundContribution',
  'completeCampaign',
  'cancelCampaign',
  'expireCampaign',
]);

export const reportTransactionSchema = z
  .object({
    campaignId: uuid,
    txHash: hex32,
    circuit: circuitNameSchema,
    milestonePosition: position.optional(),
  })
  .strict();

export const updateMeSchema = z.object({ displayName: text(1, 80) }).strict();

export const adminProfileUpdateSchema = z
  .object({
    role: z.enum(['contributor', 'organizer', 'reviewer', 'admin']).optional(),
    verificationStatus: z.enum(['unverified', 'pending', 'verified', 'rejected']).optional(),
  })
  .strict()
  .refine((o) => o.role !== undefined || o.verificationStatus !== undefined, 'nothing to update');

/** Never echo user-provided search text into PostgREST filter syntax unescaped. */
export function sanitizeSearch(q: string | undefined): string | null {
  if (!q) return null;
  const s = q.normalize('NFKC').replace(/[^\p{L}\p{N} \-']/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  return s.length >= 2 ? s : null;
}

export function slugify(title: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return base.length >= 3 ? base : `campaign${base ? `-${base}` : ''}`;
}
