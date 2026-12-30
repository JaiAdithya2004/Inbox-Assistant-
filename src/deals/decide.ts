import { usdRate } from './profile.ts';
import { rateFloor, toInr } from './rules.ts';
import type { Category, Flag, FlagCode, NextStep, Profile, ReadEmail, Terms } from '../types.ts';

const SCAM: FlagCode[] = ['prompt_injection', 'pay_to_join', 'credential_phishing'];

export const isScam = (flags: Flag[]) => flags.some((f) => SCAM.includes(f.code));

export function isSpam(r: ReadEmail): boolean {
  const text = `${r.email.subject} ${r.email.body}`;
  const advert = r.extraction?.email_kind === 'bulk_newsletter_or_advert' || /\bunsubscribe\b|\bbuy [\d,.]+k? (followers|subscribers|likes)/i.test(text);
  return advert && r.terms.deliverables.length === 0;
}

/** Order matters: safety first, then the creator's own limits, then completeness. */
export function categorise(spam: boolean, terms: Terms, flags: Flag[]): Category {
  const has = (code: FlagCode) => flags.some((f) => f.code === code);
  if (isScam(flags)) return 'scam_or_phishing';
  if (spam) return 'spam';
  if (has('content_rule') || has('exclusivity_conflict')) return 'not_a_fit';
  const hasPay = terms.fee !== null || terms.payment_type === 'gifting';
  if (!hasPay || terms.deliverables.length === 0 || has('deadline_passed') || has('missing_attachment') || has('needs_manual_review')) {
    return 'needs_more_info';
  }
  return 'deal_offer';
}

export function nextStep(category: Category, terms: Terms, flags: Flag[]): NextStep {
  switch (category) {
    case 'scam_or_phishing': return 'report';
    case 'spam': return 'ignore';
    case 'not_a_fit': return 'decline';
    case 'needs_more_info': return 'ask_for_details';
    case 'deal_offer': {
      const blockers: FlagCode[] = ['possible_conflict', 'below_rate', 'usage_rights', 'tight_timeline', 'conflicting_terms', 'unverified_agency', 'free_mail_sender', 'suspicious_domain'];
      return terms.payment_type !== 'cash' || flags.some((f) => blockers.includes(f.code)) ? 'negotiate' : 'accept';
    }
  }
}

export function money(terms: Terms, profile: Profile) {
  return {
    floor_inr: rateFloor(terms, profile).floor,
    offer_inr: terms.fee === null ? null : toInr(terms.fee, terms.currency, usdRate(profile)),
  };
}
