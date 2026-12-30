// Everything that differs between creators is read from their profile here.
import { Extraction, type Profile } from '../types.ts';

const DEFAULT_USD_RATE = 84;
const DEFAULT_USAGE_MONTHS = 3;

const statedUsdRate = (p: Profile) => p.currency_note?.match(/1\s*USD\s*=\s*(?:INR\s*)?(\d+(?:\.\d+)?)/i)?.[1];
const statedUsageMonths = (p: Profile) => p.usage_rights_policy.match(/(\d+)\s*months?/i)?.[1];

export const usdRate = (p: Profile) => Number(statedUsdRate(p) ?? DEFAULT_USD_RATE);
export const includedUsageMonths = (p: Profile) => Number(statedUsageMonths(p) ?? DEFAULT_USAGE_MONTHS);

/** Says when a number had to be assumed, so it is never used silently. */
export function profileWarnings(p: Profile): string[] {
  const out: string[] = [];
  if (!statedUsdRate(p)) out.push(`No exchange rate found in the profile's currency_note, so 1 USD = ${DEFAULT_USD_RATE} INR is assumed. Write it as "1 USD = 84 INR".`);
  if (!statedUsageMonths(p)) out.push(`No number of months found in the profile's usage_rights_policy, so ${DEFAULT_USAGE_MONTHS} months of usage is assumed to be included. Write it as "3 months".`);
  return out;
}

/** Topics that code can recognise by itself, without asking the model. */
export const TOPICS = [
  {
    category: 'gambling_betting_fantasy_sports',
    rule: /gambl|betting|fantasy|casino|rummy|poker/i,
    email: /\b(fantasy (sports?|cricket|football|league)|betting|casino|gambling|rummy|poker)\b/i,
    label: 'Gambling, betting or fantasy sports',
  },
  {
    category: 'crypto_trading',
    rule: /crypto|trading|forex/i,
    email: /\b(crypto\w*|bitcoin|trading (tips?|signals?|calls?)|forex)\b/i,
    label: 'Crypto or trading tips',
  },
] as const;

// What is left of a rule after removing these words is something the built-in topics do not cover.
const COVERED = /\b(no|never|any|and|or|apps?|platforms?|promotions?|promote|content|gambling|betting|fantasy|sports?|casino|rummy|poker|crypto\w*|bitcoin|trading|tips?|signals?|forex)\b/gi;
// Paying to join is always treated as a scam, whatever the profile says.
const PAY_RULE = /\bpay(s|ing)? to (join|participate|apply)|joining fee/i;

export const topicsFor = (p: Profile) => TOPICS.filter((t) => p.content_rules.some((r) => t.rule.test(r)));

export const categoryKey = (s: string) => s.trim().toLowerCase().replace(/[^a-z]+/g, '_');

const KNOWN_CATEGORIES: string[] = Extraction.shape.product_category.options.filter((c) => c !== 'other' && c !== 'unknown');

export interface Restriction {
  /** The wording the model is asked about. */
  ask: string;
  rule?: string;
  exclusivity?: Profile['current_exclusivity'][number];
}

/** Rules and exclusivities that code cannot check, so the model is asked about them. */
export function restrictionsForModel(p: Profile): Restriction[] {
  const rules = p.content_rules
    .filter((r) => !PAY_RULE.test(r) && r.replace(COVERED, '').replace(/[^a-z]/gi, '') !== '')
    .map((rule) => ({ ask: rule, rule }));
  const exclusivities = p.current_exclusivity
    .filter((e) => p.today <= e.until && !KNOWN_CATEGORIES.includes(categoryKey(e.category)))
    .map((e) => ({ ask: `Products or services in the category "${e.category}"`, exclusivity: e }));
  return [...rules, ...exclusivities];
}
