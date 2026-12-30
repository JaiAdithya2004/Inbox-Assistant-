import { categorise, isScam, isSpam, money, nextStep } from './decide.ts';
import { usdRate } from './profile.ts';
import { domainOf, flag, inr, senderKind, termFlags, toInr } from './rules.ts';
import type { Deal, Flag, Profile, ReadEmail, Terms } from '../types.ts';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** "acmefoods.com" matches the brand "Acme Foods": the brand is writing from its own domain. */
function fromBrandDomain(r: ReadEmail, brand: string | null): boolean {
  if (!brand || senderKind(r.email.from) === 'free_mail') return false;
  return slug(domainOf(r.email.from).split('.')[0]!) === slug(brand);
}

function sameDeal(group: ReadEmail[], r: ReadEmail): boolean {
  return group.some((g) => {
    const a = g.terms.product_category;
    const b = r.terms.product_category;
    if (a !== b && a !== 'unknown' && b !== 'unknown' && a !== 'other' && b !== 'other') return false;
    if (g.email.from.toLowerCase() === r.email.from.toLowerCase()) return true;
    if (g.terms.brand && r.terms.brand) return slug(g.terms.brand) === slug(r.terms.brand);
    return senderKind(r.email.from) === 'company' && domainOf(g.email.from) === domainOf(r.email.from);
  });
}

/**
 * The latest stated value wins. A fee the brand stated that is then changed by someone else
 * (agency, other domain) is still updated, but flagged so it gets confirmed before accepting.
 */
function merge(emails: ReadEmail[], rate: number): { terms: Terms; history: string[]; conflicts: Flag[] } {
  const brand = emails.map((r) => r.terms.brand).find(Boolean) ?? null;
  let terms: Terms = emails[0]!.terms;
  let brandFee = fromBrandDomain(emails[0]!, brand) ? terms : null;
  const history: string[] = [];
  let conflicts: Flag[] = [];
  const rupees = (t: Terms) => toInr(t.fee!, t.currency, rate);
  if (terms.fee !== null) history.push(`${emails[0]!.email.id}: fee ${inr(rupees(terms))}`);

  for (const r of emails.slice(1)) {
    const next = r.terms;
    const direct = fromBrandDomain(r, brand);
    if (next.fee !== null) {
      if (terms.fee !== null && rupees(next) !== rupees(terms)) history.push(`${r.email.id}: fee changed to ${inr(rupees(next))}`);
      // The brand writing again settles any earlier disagreement.
      if (direct) [brandFee, conflicts] = [next, []];
      else if (brandFee && rupees(next) !== rupees(brandFee)) {
        conflicts = [flag('conflicting_terms', `${r.email.id} (${r.email.from}) states ${inr(rupees(next))}, but the brand itself said ${inr(rupees(brandFee))}. Confirm with the brand.`)];
      }
    }

    const pick = <K extends keyof Terms>(key: K): Terms[K] => {
      const v = next[key];
      const empty = v === null || v === 'unknown' || v === 'none_stated' || (Array.isArray(v) && v.length === 0);
      return empty ? terms[key] : v;
    };
    terms = {
      brand: terms.brand ?? next.brand,
      contact_name: direct ? (next.contact_name ?? terms.contact_name) : (terms.contact_name ?? next.contact_name),
      product: pick('product'),
      product_category: pick('product_category'),
      deliverables: pick('deliverables'),
      fee: pick('fee'),
      currency: pick('currency'),
      payment_type: pick('payment_type'),
      gift_value_inr: pick('gift_value_inr'),
      start_date: pick('start_date'),
      deadline: pick('deadline'),
      usage_months: pick('usage_months'),
      usage_perpetual: terms.usage_perpetual || next.usage_perpetual,
      usage_whitelisting: terms.usage_whitelisting || next.usage_whitelisting,
    };
  }
  return { terms, history, conflicts };
}

export function buildDeals(read: ReadEmail[], profile: Profile): Deal[] {
  const groups: ReadEmail[][] = [];
  const sorted = [...read].sort((a, b) => a.email.received_at.localeCompare(b.email.received_at));
  for (const r of sorted) {
    // Scams and spam stay alone, so they can never change the terms of a real deal.
    const alone = isScam(r.flags) || isSpam(r);
    const group = alone ? undefined : groups.find((g) => !isScam(g[0]!.flags) && !isSpam(g[0]!) && sameDeal(g, r));
    if (group) group.push(r);
    else groups.push([r]);
  }

  return groups.map((emails) => {
    const { terms, history, conflicts } = merge(emails, usdRate(profile));
    // Rate and date checks on a scam's made-up terms would only add noise.
    const ofTerms = emails.some((r) => isScam(r.flags)) ? [] : termFlags(terms, profile);
    const all = [...emails.flatMap((r) => r.flags), ...conflicts, ...ofTerms];
    const flags = all.filter((f, i) => all.findIndex((g) => g.code === f.code && g.reason === f.reason) === i);
    const category = categorise(emails.length === 1 && isSpam(emails[0]!), terms, flags);
    const direct = emails.filter((r) => fromBrandDomain(r, terms.brand)).at(-1) ?? emails.at(-1)!;
    return {
      id: emails[0]!.email.id,
      email_ids: emails.map((r) => r.email.id),
      contact_email: direct.email.from,
      language: direct.extraction?.language ?? 'english',
      terms,
      history,
      flags,
      category,
      next_step: nextStep(category, terms, flags),
      ...money(terms, profile),
      draft: null,
    };
  });
}
