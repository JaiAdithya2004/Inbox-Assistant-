import { z } from 'zod';
import type { Llm } from '../model/llm.ts';
import { amountsIn } from '../deals/parse.ts';
import { languageOf } from '../model/extract.ts';
import { includedUsageMonths } from '../deals/profile.ts';
import { domainOf, inr } from '../deals/rules.ts';
import type { Deal, Profile } from '../types.ts';

const CHECK_FIRST = 'Thank them and say you need to check whether this fits your current commitments before going further.';
const CONFIRM_TO_AGENCY = 'Say you will share GST and payment details once the brand has confirmed the agency is acting for them.';
const CONFIRM_TO_BRAND = 'Include this question, keeping "me" and "your": "Could you confirm that the agency which wrote to me is handling this campaign for you?" Then say you will share GST details after that.';

/**
 * Code decides what the reply says. It never sees the sender's own wording, only checked facts,
 * so text in an email cannot steer what the creator is asked to send.
 */
export function draftPoints(deal: Deal, profile: Profile): string[] {
  const { terms, flags } = deal;
  const has = (code: string) => flags.some((f) => f.code === code);
  const points: string[] = [];

  if (deal.next_step === 'decline') {
    points.push('Thank them and politely decline this campaign.');
    const ex = profile.current_exclusivity.find(() => has('exclusivity_conflict'));
    if (ex) points.push('Say you have an existing category exclusivity, so you cannot take this on. Do not name the other brand.');
    if (has('content_rule')) points.push('Say you do not promote this category.');
    return points;
  }

  if (deal.next_step === 'ask_for_details') {
    points.push('Thank them and say you are interested in hearing more.');
    if (has('missing_attachment')) points.push('Say the attachment did not arrive and ask them to resend it.');
    if (has('deadline_passed')) points.push('Say the requested go-live date has already passed and ask for the correct date.');
    if (!terms.deliverables.length) points.push('Ask which deliverables they want.');
    if (terms.fee === null) points.push('Ask for their budget.');
    if (!terms.deadline) points.push('Ask for the timeline.');
    points.push('Ask what usage rights they need.');
    return points;
  }

  if (has('possible_conflict')) points.push(CHECK_FIRST);
  else points.push(deal.next_step === 'accept' ? 'Thank them and confirm you are happy to go ahead.' : 'Thank them and say you are interested.');
  if (has('below_rate') && deal.floor_inr !== null) {
    points.push(
      terms.payment_type === 'gifting'
        ? `Say you do not do this for product alone; your fee for these deliverables is ${inr(deal.floor_inr)}.`
        : `Say your fee for these deliverables is ${inr(deal.floor_inr)}.`,
    );
  }
  if (has('usage_rights')) {
    points.push(`Say the quoted fee covers up to ${includedUsageMonths(profile)} months of paid-ad usage; anything longer, perpetual or whitelisting is priced separately. Ask what duration they need.`);
  }
  if (has('tight_timeline')) points.push('Say the timeline is very tight and ask whether the dates can move.');
  if (has('unverified_agency')) {
    // The wording depends on who receives the reply: the brand itself, or the third party.
    const toThirdParty = flags.some((f) => f.code === 'unverified_agency' && f.reason.includes(`(${domainOf(deal.contact_email)})`));
    points.push(toThirdParty ? CONFIRM_TO_AGENCY : CONFIRM_TO_BRAND);
  }
  if (has('free_mail_sender')) points.push('Ask for the business name, website and advance payment terms.');
  return points;
}

const LINES: Record<string, string> = {
  [CHECK_FIRST]: 'Thanks for reaching out. I need to check whether this fits my current commitments before going further.',
  'Say you have an existing category exclusivity, so you cannot take this on. Do not name the other brand.': 'I have an existing exclusivity in this category, so I cannot take this on.',
  'Say you do not promote this category.': 'I do not promote this category.',
  'Say the attachment did not arrive and ask them to resend it.': 'The attachment did not come through. Could you resend it?',
  'Say the requested go-live date has already passed and ask for the correct date.': 'The go-live date in your email has already passed. Could you confirm the correct date?',
  'Ask which deliverables they want.': 'Which deliverables do you have in mind?',
  'Ask for their budget.': 'What is your budget?',
  'Ask for the timeline.': 'What is the timeline?',
  'Ask what usage rights they need.': 'What usage rights would you need?',
  'Say the timeline is very tight and ask whether the dates can move.': 'The timeline is very tight. Is there any flexibility on the dates?',
  [CONFIRM_TO_BRAND]: 'Could you confirm that the agency which wrote to me is handling this campaign for you? I will share GST details after that.',
  [CONFIRM_TO_AGENCY]: 'I will share GST and payment details once the brand confirms your agency is handling this campaign.',
  'Ask for the business name, website and advance payment terms.': 'Could you share your business name, website and advance payment terms?',
  'Thank them and politely decline this campaign.': 'Thank you for thinking of me, but I will have to pass on this one.',
  'Thank them and say you are interested in hearing more.': 'Thanks for reaching out. I would love to hear more.',
  'Thank them and confirm you are happy to go ahead.': 'Thanks for the offer. I am happy to go ahead. Please send the agreement.',
  'Thank them and say you are interested.': 'Thanks for reaching out. I am interested.',
};

// Used when the model answers a Hinglish email in English. Points with no line here stay in English.
const HINGLISH: Record<string, string> = {
  'Thank them and say you are interested.': 'Message ke liye thank you. Mujhe yeh collab karne mein interest hai.',
  'Thank them and say you are interested in hearing more.': 'Message ke liye thank you. Mujhe aur details chahiye.',
  'Ask for the business name, website and advance payment terms.': 'Kya aap apna business name, website aur advance payment terms share kar sakte hain?',
  'Ask which deliverables they want.': 'Aapko kaun se deliverables chahiye?',
  'Ask for their budget.': 'Aapka budget kya hai?',
  'Ask for the timeline.': 'Timeline kya hai?',
  'Ask what usage rights they need.': 'Aapko kaun se usage rights chahiye?',
};

export function frame(deal: Deal, body: string, profile: Profile): string {
  const to = deal.terms.contact_name ?? (deal.terms.brand ? `${deal.terms.brand} team` : 'there');
  const hello = deal.language === 'english' || deal.language === 'other' ? 'Hi' : 'Namaste';
  return `${hello} ${to},\n\n${body.trim()}\n\nBest,\n${profile.name.split(' ')[0]}`;
}

export function template(deal: Deal, points: string[], profile: Profile): string {
  const hinglish = deal.language === 'hinglish' || deal.language === 'hindi';
  const lines = points.map((p) => (hinglish ? (HINGLISH[p] ?? p.replace(/^Say your fee for these deliverables is (.*)\.$/, 'In deliverables ke liye meri fee $1 hai.')) : p))
    .map((p) => LINES[p] ?? p
    .replace(/^Say you do not do this for product alone; your fee/, 'I do not take these on for product alone. My fee')
    .replace(/^Say your fee/, 'My fee')
    .replace(/^Say the quoted fee covers/, 'My fee covers')
    .replace('is priced separately. Ask what duration they need.', 'is priced separately. What duration do you need?'));
  return frame(deal, lines.join(' '), profile);
}

/** Rejects a model draft that adds numbers, personal details or links that code did not approve. */
export function draftProblem(text: string, points: string[], deal: Deal): string | null {
  const allowed = new Set(amountsIn(`${points.join(' ')} ${deal.terms.product ?? ''} ${deal.terms.brand ?? ''}`));
  const extra = amountsIn(text).find((n) => !allowed.has(n));
  if (extra !== undefined) return `unapproved number ${extra}`;
  if (/https?:|www\.|@/.test(text)) return 'contains a link or address';
  if (/\b(address|phone|whatsapp|account number|otp|password|gstin)\b/i.test(text)) return 'mentions personal details';
  if (deal.floor_inr !== null && points.some((p) => p.includes(inr(deal.floor_inr!))) && !amountsIn(text).includes(deal.floor_inr)) return 'dropped the fee';
  if (text.length < 40 || text.length > 900) return 'wrong length';
  return null;
}

const Draft = z.object({ reply: z.string() });

const SYSTEM = `You write a short email reply for a content creator to review before sending.
Cover every point you are given and nothing else: no extra numbers, promises, dates or personal details.
Write only the body: no greeting, no sign-off, no names. Under 90 words. Warm and direct. Plain text, no subject line.`;

export async function writeDraft(llm: Llm, deal: Deal, profile: Profile): Promise<Deal['draft']> {
  if (deal.next_step === 'ignore' || deal.next_step === 'report') return null;
  const points = draftPoints(deal, profile);
  const language = deal.language === 'english' || deal.language === 'other'
    ? 'English'
    : 'Hinglish (Hindi written in the Latin alphabet, mixed with English)';
  const user = [
    `Write in ${language}.`,
    `Points:\n${points.map((p) => `- ${p}`).join('\n')}`,
  ].join('\n');
  try {
    const { reply } = Draft.parse(await llm.json(SYSTEM, user, z.toJSONSchema(Draft), `draft ${deal.id}`));
    const greeted = /^\s*(hi|hello|hey|dear|namaste)\b/i.test(reply);
    const wrongLanguage = language !== 'English' && languageOf(reply) === 'english';
    if (!greeted && !wrongLanguage && !draftProblem(reply, points, deal)) return { text: frame(deal, reply, profile), source: 'model' };
  } catch (err) {
    if (!(err instanceof z.ZodError || err instanceof SyntaxError)) throw err;
  }
  return { text: template(deal, points, profile), source: 'template' };
}
