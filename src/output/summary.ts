import { profileWarnings } from '../deals/profile.ts';
import { inr } from '../deals/rules.ts';
import type { Deal, NextStep, Profile } from '../types.ts';

const VERB: Record<NextStep, string> = {
  accept: 'Accept', negotiate: 'Negotiate', ask_for_details: 'Ask for details',
  decline: 'Decline', ignore: 'Ignore', report: 'Report',
};

const name = (d: Deal) => d.terms.brand ?? d.contact_email;
const ids = (d: Deal) => d.email_ids.join(', ');
const has = (d: Deal, code: string) => d.flags.some((f) => f.code === code);
// The offer line already shows offer against rate.
const why = (d: Deal) => d.flags.filter((f) => f.code !== 'below_rate').map((f) => f.reason).join(' ');

export function summarise(deals: Deal[], profile: Profile): string {
  const danger = deals.filter((d) => d.category === 'scam_or_phishing');
  const live = deals.filter((d) => d.category === 'deal_offer').sort((a, b) => (b.offer_inr ?? 0) - (a.offer_inr ?? 0));
  const urgent = live.filter((d) => has(d, 'tight_timeline'));
  const ask = deals.filter((d) => d.category === 'needs_more_info');
  const no = deals.filter((d) => d.category === 'not_a_fit');
  const spam = deals.filter((d) => d.category === 'spam');
  const out = [`# Brand inbox for ${profile.name}, ${profile.today}`, ''];
  for (const w of profileWarnings(profile)) out.push(`> **Check your profile:** ${w}`, '');

  const section = (title: string, list: Deal[], line: (d: Deal) => string) => {
    if (list.length) out.push(`## ${title}`, '', ...list.map((d) => `- ${line(d)}`), '');
  };
  const offer = (d: Deal) => {
    const pay = d.offer_inr !== null ? inr(d.offer_inr) : 'product only';
    const rate = d.floor_inr !== null ? `, your rate ${inr(d.floor_inr)}` : '';
    return `**${name(d)}** (${ids(d)}): ${pay}${rate}. **${VERB[d.next_step]}.** ${why(d)}`.trim();
  };

  section('Do not reply to these', danger, (d) => `**${d.contact_email}** (${ids(d)}): ${why(d)} Report and delete.`);
  const unsure = live.filter((d) => has(d, 'possible_conflict'));
  section('Check against your rules first', unsure, offer);
  section('Needs you today', urgent.filter((d) => !unsure.includes(d)), offer);
  section('Other offers', live.filter((d) => !urgent.includes(d) && !unsure.includes(d)), offer);
  section('Ask for details first', ask, (d) => `**${name(d)}** (${ids(d)}): ${why(d) || 'Key terms are missing.'}`);
  section('Decline', no, (d) => `**${name(d)}** (${ids(d)}): ${why(d)}`);
  section('Ignore', spam, (d) => `${d.contact_email} (${ids(d)})`);
  out.push('_Drafts are suggestions for you to check. Nothing has been sent._', '');
  return out.join('\n');
}
