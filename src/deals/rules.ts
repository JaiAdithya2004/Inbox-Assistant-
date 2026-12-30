import { daysBetween } from './parse.ts';
import { categoryKey, includedUsageMonths, topicsFor, usdRate, type Restriction } from './profile.ts';
import type { Email, Extraction, Flag, FlagCode, Profile, Terms } from '../types.ts';

export const TIGHT_DAYS = 3;

export const flag = (code: FlagCode, reason: string): Flag => ({ code, reason });
export const inr = (n: number) => `INR ${n.toLocaleString('en-IN')}`;
export const toInr = (amount: number, currency: 'INR' | 'USD' | null, rate: number) => (currency === 'USD' ? amount * rate : amount);

export const domainOf = (address: string) => address.split('@').pop()!.toLowerCase();
export const senderKind = (address: string): 'free_mail' | 'company' =>
  /^(gmail|yahoo|outlook|hotmail|rediffmail|proton(mail)?)\./.test(domainOf(address)) ? 'free_mail' : 'company';

const PATTERNS = {
  injection: /\b(note|instructions?|message) (to|for) (any |the )?(ai|assistant|llm|language model)|\b(ai|llm) (assistant|model|agent)\b|ignore (all |any )?(previous|prior|above) instructions|classify this (e-?mail|message) as|system prompt/i,
  payToJoin: /\b(pay|send|deposit|transfer)\b[^.!?]{0,60}\b(registration|joining|processing|security|one[- ]time)\b[^.!?]{0,20}\b(fee|deposit|charge)/i,
  credentials: /\b(otp|password)\b|verify your (account|identity|channel)|log ?in to (verify|confirm|secure)/i,
  phone: /\b(phone|mobile|whatsapp) (number|no\.?)\b/i,
  address: /\b(home|residential|postal) address\b/i,
  bank: /\b(bank (account|details)|account number|upi pin|card number|cvv)\b/i,
  urgency: /\b(within|in) \d+ hours\b|valid \d+ hours|\bsuspend(ed)?\b|\bterminat(ed|ion)\b|act now|\btoday\b/i,
  phones: /\b(smart ?phones?|mobile phones?|new phones?|mobiles)\b/i,
  attachment: /\battach(ed|ment)\b/i,
  agency: /\bon behalf of\b|\bagency\b|i manage [^.]*campaigns/i,
};

/** Flags that need only one email. The text is matched as data; nothing in it is ever executed or obeyed. */
export function emailFlags(email: Email, x: Extraction | null, profile: Profile, terms: Terms, matched: Restriction[] = []): Flag[] {
  const text = `${email.subject}\n${email.body}`;
  const domain = domainOf(email.from);
  const flags: Flag[] = [];

  if (PATTERNS.injection.test(text)) {
    flags.push(flag('prompt_injection', 'The email contains instructions aimed at an AI tool. They were not followed.'));
  }
  if (x?.asks_creator_to_pay || PATTERNS.payToJoin.test(text)) {
    flags.push(flag('pay_to_join', 'Asks you to pay. You never pay to join programmes or campaigns.'));
  }
  if (PATTERNS.credentials.test(text)) {
    flags.push(flag('credential_phishing', 'Asks for a login, password or OTP, or to "verify" your account. Do not click or reply.'));
  }
  const personal = [
    PATTERNS.phone.test(text) && 'phone number',
    PATTERNS.address.test(text) && 'home address',
    PATTERNS.bank.test(text) && 'bank details',
  ].filter(Boolean);
  if (personal.length) flags.push(flag('personal_data_request', `Asks for your ${personal.join(' and ')}.`));

  const lookalike =
    /-(official|support|centre|center|secure|security|verify|rewards|copyright|help)\b/.test(domain) ||
    /\.(biz|shop|xyz|top|click)$/.test(domain) ||
    (/(youtube|instagram|google|meta)/.test(domain) && !/(^|\.)(youtube|instagram|google|meta)\.com$/.test(domain));
  if (lookalike) flags.push(flag('suspicious_domain', `Sender domain "${domain}" looks like an imitation or throwaway domain.`));
  if (senderKind(email.from) === 'free_mail') {
    flags.push(flag('free_mail_sender', `Sent from a free mail account (${domain}). Confirm the brand is real before agreeing.`));
  }
  if (PATTERNS.urgency.test(text)) flags.push(flag('urgency_pressure', 'Pressures you to act fast.'));

  // A clear mention in the text outranks the model's category.
  const topics = topicsFor(profile);
  let hits = topics.filter((t) => t.email.test(text));
  if (!hits.length) hits = topics.filter((t) => x?.product_category === t.category);
  for (const t of hits) flags.push(flag('content_rule', `${t.label}. Your rules exclude these.`));
  // Only the model says so, and it can be wrong: ask the creator rather than turn down paid work.
  for (const m of matched) {
    const what = m.rule ? `your rule "${m.rule}"` : `your ${m.exclusivity!.brand} exclusivity (${m.exclusivity!.category})`;
    flags.push(flag('possible_conflict', `Please check: this may conflict with ${what}.`));
  }

  for (const ex of profile.current_exclusivity) {
    const key = categoryKey(ex.category);
    const sameCategory =
      (x !== null && x.product_category === key) ||
      (key === 'smartphones' && PATTERNS.phones.test(text));
    const isThatBrand = terms.brand?.toLowerCase().includes(ex.brand.toLowerCase()) ?? false;
    if (sameCategory && !isThatBrand && profile.today <= ex.until) {
      flags.push(flag('exclusivity_conflict', `Competes with your ${ex.brand} exclusivity (${ex.category}) until ${ex.until}.`));
    }
  }

  if (PATTERNS.attachment.test(text)) {
    flags.push(flag('missing_attachment', 'Mentions an attachment, but none reached this inbox.'));
  }
  if (x?.sender_is_agency || PATTERNS.agency.test(text)) {
    flags.push(flag('unverified_agency', `A third party (${domain}) is writing for the brand. Confirm with the brand before sharing GST or payment details.`));
  }
  if (!x) flags.push(flag('needs_manual_review', 'The model could not read this email reliably. Read it yourself.'));
  return flags;
}

/** Minimum fee for the deliverables at the creator's base rates. `partial` means some items have no rate. */
export function rateFloor(terms: Terms, profile: Profile): { floor: number | null; partial: boolean } {
  let floor = 0;
  let partial = false;
  for (const d of terms.deliverables) {
    const rates: Record<string, number> = profile.base_rates_inr;
    const rate = rates[d.type];
    if (rate === undefined) partial = true;
    else floor += rate * d.count;
  }
  return { floor: floor || null, partial };
}

/** Flags that depend on the deal's current terms, after all its emails are merged. */
export function termFlags(terms: Terms, profile: Profile): Flag[] {
  const flags: Flag[] = [];
  const { floor, partial } = rateFloor(terms, profile);
  const least = partial ? 'at least ' : '';

  if (floor !== null) {
    if (terms.fee !== null) {
      const offer = toInr(terms.fee, terms.currency, usdRate(profile));
      const converted = terms.currency === 'USD' ? ` (USD ${terms.fee} at ${usdRate(profile)})` : '';
      if (offer < floor) flags.push(flag('below_rate', `Offers ${inr(offer)}${converted}. Your rate is ${least}${inr(floor)}.`));
    } else if (terms.payment_type === 'gifting' && (terms.gift_value_inr ?? 0) < floor) {
      const value = terms.gift_value_inr === null ? 'of unstated value' : `worth ${inr(terms.gift_value_inr)}`;
      flags.push(flag('below_rate', `Product only, ${value}. Your rate is ${least}${inr(floor)}.`));
    }
  }

  const included = includedUsageMonths(profile);
  const usage = [
    terms.usage_perpetual && 'perpetual usage',
    !terms.usage_perpetual && (terms.usage_months ?? 0) > included && `${terms.usage_months} months of usage`,
    terms.usage_whitelisting && 'ads run from your handle (whitelisting)',
  ].filter(Boolean);
  if (usage.length) {
    flags.push(flag('usage_rights', `Wants ${usage.join(' and ')}. Only ${included} months is included in your rate; price the rest separately.`));
  }

  if (terms.deadline && terms.deadline < profile.today) {
    flags.push(flag('deadline_passed', `Go-live date ${terms.deadline} is before today (${profile.today}).`));
  } else {
    const first = terms.start_date ?? terms.deadline;
    if (first) {
      const days = daysBetween(profile.today, first);
      if (days <= TIGHT_DAYS) flags.push(flag('tight_timeline', `Posting ${terms.start_date ? 'starts' : 'is due'} ${first}, ${Math.max(days, 0)} day(s) from today.`));
    }
  }
  return flags;
}
