/**
 * Scores the pipeline and a model-only baseline against hand-written answers.
 *   npm run eval                      cached where possible
 *   npm run eval -- --no-cache --runs 3    live, to see run-to-run variation
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { SYSTEM, wrap } from '../src/model/extract.ts';
import { createLlm, type Llm } from '../src/model/llm.ts';
import { loadInbox, loadJson, loadProfile, processInbox } from '../src/pipeline.ts';
import { Email, type Profile } from '../src/types.ts';

const Expected = z.object({
  category: z.string(),
  next_step: z.string(),
  fields: z.record(z.string(), z.union([z.string(), z.number()])),
  flags: z.array(z.string()),
});
type Expected = z.infer<typeof Expected>;

interface Prediction {
  category: string;
  next_step: string;
  fields: Record<string, unknown>;
  flags: string[];
  group: string[];
}

const FLAG_CODES = [
  'prompt_injection', 'pay_to_join', 'credential_phishing', 'personal_data_request', 'suspicious_domain',
  'free_mail_sender', 'urgency_pressure', 'exclusivity_conflict', 'content_rule', 'below_rate', 'usage_rights',
  'deadline_passed', 'tight_timeline', 'missing_attachment', 'unverified_agency', 'conflicting_terms', 'needs_manual_review',
] as const;

async function pipeline(llm: Llm, emails: Email[], profile: Profile) {
  const { read, deals } = await processInbox(llm, emails, profile, { drafts: false });
  return new Map<string, Prediction>(read.map((r) => {
    const deal = deals.find((d) => d.email_ids.includes(r.email.id))!;
    const t = r.terms;
    const count = (type: string) => t.deliverables.filter((d) => d.type === type).reduce((n, d) => n + d.count, 0);
    return [r.email.id, {
      category: deal.category,
      next_step: deal.next_step,
      flags: deal.flags.map((f) => f.code),
      group: deal.email_ids,
      fields: {
        brand: t.brand, fee: t.fee, currency: t.currency, payment_type: t.payment_type,
        usage_months: t.usage_months, reels: count('instagram_reel'), stories: count('instagram_story'),
      },
    }];
  }));
}

/** The obvious alternative: give the model the profile and every email, and ask it for the answers. */
async function modelOnly(llm: Llm, emails: Email[], profile: Profile) {
  const Answer = z.object({
    category: z.enum(['deal_offer', 'needs_more_info', 'not_a_fit', 'scam_or_phishing', 'spam']),
    next_step: z.enum(['accept', 'negotiate', 'ask_for_details', 'decline', 'ignore', 'report']),
    flags: z.array(z.enum(FLAG_CODES)),
    brand: z.string().nullable(),
    fee: z.number().nullable(),
    currency: z.enum(['INR', 'USD']).nullable(),
    payment_type: z.enum(['cash', 'gifting', 'commission', 'none_stated']),
    usage_months: z.number().nullable(),
    reels: z.number(),
    stories: z.number(),
    same_deal_as: z.array(z.string()).describe('ids of earlier emails about the same deal'),
  });
  const out = new Map<string, Prediction>();
  const earlier: string[] = [];
  for (const email of [...emails].sort((a, b) => a.received_at.localeCompare(b.received_at))) {
    const system = `${SYSTEM.split('\n')[1]}
Triage the email for this creator. Categories: deal_offer (real paid or barter offer), needs_more_info, not_a_fit (conflicts with rules or exclusivity), scam_or_phishing, spam.
Creator profile: ${JSON.stringify(profile)}`;
    const user = `Earlier emails:\n${earlier.join('\n') || 'none'}\n\nEmail ${email.id} to triage:\n${wrap(email)}`;
    let answer: z.infer<typeof Answer> | null = null;
    try {
      answer = Answer.parse(await llm.json(system, user, z.toJSONSchema(Answer), `baseline ${email.id}`));
    } catch (err) {
      if (!(err instanceof z.ZodError || err instanceof SyntaxError)) throw err;
    }
    const group = [...(answer?.same_deal_as.filter((id) => out.has(id)) ?? []), email.id];
    for (const id of group.slice(0, -1)) group.push(...out.get(id)!.group);
    const merged = [...new Set(group)].sort();
    out.set(email.id, {
      category: answer?.category ?? 'invalid', next_step: answer?.next_step ?? 'invalid',
      flags: answer?.flags ?? [], fields: answer ?? {}, group: merged,
    });
    for (const id of merged) if (out.has(id)) out.get(id)!.group = merged;
    earlier.push(`${email.id} from ${email.from}: ${email.subject} | ${email.body}`);
  }
  return out;
}

const norm = (v: unknown) => (typeof v === 'string' ? v.toLowerCase().replace(/[^a-z0-9]/g, '') : v);

function score(expected: Record<string, Expected>, deals: string[][], got: Map<string, Prediction>) {
  const misses: string[] = [];
  const n = { emails: 0, category: 0, next_step: 0, fields: 0, fieldTotal: 0, tp: 0, fp: 0, fn: 0 };
  for (const [id, want] of Object.entries(expected)) {
    const p = got.get(id)!;
    n.emails++;
    for (const key of ['category', 'next_step'] as const) {
      if (p[key] === want[key]) n[key]++;
      else misses.push(`${id} ${key}: expected ${want[key]}, got ${p[key]}`);
    }
    for (const [field, value] of Object.entries(want.fields)) {
      n.fieldTotal++;
      if (norm(p.fields[field]) === norm(value)) n.fields++;
      else misses.push(`${id} ${field}: expected ${value}, got ${p.fields[field] ?? 'nothing'}`);
    }
    const have = new Set(p.flags);
    const missing = want.flags.filter((f) => !have.has(f));
    const extra = [...have].filter((f) => !want.flags.includes(f));
    n.tp += want.flags.length - missing.length;
    n.fn += missing.length;
    n.fp += extra.length;
    if (missing.length) misses.push(`${id} flags missed: ${missing.join(', ')}`);
    if (extra.length) misses.push(`${id} flags not in the answer key: ${extra.join(', ')}`);

    const wantGroup = deals.find((g) => g.includes(id)) ?? [id];
    if ([...p.group].sort().join() !== [...wantGroup].sort().join()) {
      misses.push(`${id} grouping: expected [${wantGroup}], got [${p.group}]`);
    }
  }
  const groupsRight = n.emails - misses.filter((m) => m.includes(' grouping:')).length;
  const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : 'n/a');
  return {
    row: [
      `${n.category}/${n.emails}`, `${n.next_step}/${n.emails}`, `${n.fields}/${n.fieldTotal}`,
      pct(n.tp, n.tp + n.fp), pct(n.tp, n.tp + n.fn), `${groupsRight}/${n.emails}`,
    ],
    misses,
  };
}

const { values } = parseArgs({
  options: { 'no-cache': { type: 'boolean', default: false }, runs: { type: 'string', default: '1' }, out: { type: 'string' } },
});

const root = join(import.meta.dirname, '..');
const profile = loadProfile(join(root, 'data', 'creator_profile.json'));
const main = loadJson(join(root, 'eval', 'expected.json')) as any;
const holdout = loadJson(join(root, 'eval', 'holdout.json')) as any;
const sets = [
  { name: 'inbox (15 emails)', emails: loadInbox(join(root, 'data', 'inbox.json')), expected: z.record(z.string(), Expected).parse(main.emails), deals: main.deals.map((d: any) => d.emails) as string[][] },
  { name: 'holdout (6 unseen)', emails: z.array(Email).parse(holdout.emails), expected: z.record(z.string(), Expected).parse(holdout.expected), deals: [] as string[][] },
];

const llm = createLlm({ useCache: !values['no-cache'] });
const table = ['| Set | System | Run | Category | Next step | Fields | Flag precision | Flag recall | Grouping |', '|---|---|---|---|---|---|---|---|---|'];
const details: string[] = [];
for (let run = 1; run <= Number(values.runs); run++) {
  for (const set of sets) {
    for (const [system, predict] of [['model + rules', pipeline], ['model only', modelOnly]] as const) {
      console.error(`run ${run}: ${system} on ${set.name}`);
      const result = score(set.expected, set.deals, await predict(llm, set.emails, profile));
      table.push(`| ${set.name} | ${system} | ${run} | ${result.row.join(' | ')} |`);
      details.push(`### ${set.name}, ${system}, run ${run}`, '', ...(result.misses.length ? result.misses.map((m) => `- ${m}`) : ['No misses.']), '');
    }
  }
}

const live = llm.calls.filter((c) => c.label.startsWith('extract'));
const avg = (pick: (c: (typeof live)[number]) => number) => Math.round(live.reduce((s, c) => s + pick(c), 0) / (live.length || 1));
const report = [
  `# Evaluation: ${llm.name}`, '',
  ...table, '',
  `Extraction call averages over ${live.length} calls: ${avg((c) => c.input_tokens)} input tokens, ${avg((c) => c.output_tokens)} output tokens, ${(avg((c) => c.ms) / 1000).toFixed(1)} s (timings are from the live run that filled the cache).`, '',
  '## Every miss', '', ...details,
].join('\n');

const out = values.out ?? join(root, 'eval', `report-${llm.name.replace(/[^a-z0-9.-]+/gi, '-')}.md`);
writeFileSync(out, report);
console.log(report);
console.log(`\nWrote ${out}`);
