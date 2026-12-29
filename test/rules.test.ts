import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { draftPoints, draftProblem, template } from '../src/draft.ts';
import { groundingProblem, toTerms } from '../src/extract.ts';
import { buildDeals } from '../src/group.ts';
import { amountsIn, datesIn } from '../src/parse.ts';
import { loadInbox, loadProfile } from '../src/pipeline.ts';
import { emailFlags } from '../src/rules.ts';
import type { Email, Extraction, ReadEmail } from '../src/types.ts';

const data = join(import.meta.dirname, '..', 'data');
const profile = loadProfile(join(data, 'creator_profile.json'));
const inbox = loadInbox(join(data, 'inbox.json'));
const email = (id: string) => inbox.find((e) => e.id === id)!;

const blank: Extraction = {
  email_kind: 'brand_outreach', brand: null, contact_name: null, sender_is_agency: false, product: null,
  product_category: 'unknown', deliverables: [], fee_amount: null, currency: null, payment_type: 'none_stated',
  gift_value_inr: null, usage_months: null, usage_perpetual: false, usage_whitelisting: false,
  asks_creator_to_pay: false, language: 'english',
};

function read(e: Email, part: Partial<Extraction> = {}): ReadEmail {
  const extraction = { ...blank, ...part };
  const terms = toTerms(extraction, e);
  return { email: e, extraction, terms, flags: emailFlags(e, extraction, profile, terms) };
}

const dewLab: Partial<Extraction> = {
  brand: 'Dew Lab', product_category: 'skincare_beauty', payment_type: 'cash', currency: 'INR',
  deliverables: [{ type: 'instagram_reel', count: 2 }, { type: 'instagram_story', count: 3 }],
};

test('reads Indian and shorthand amounts', () => {
  assert.deepEqual(amountsIn('INR 1,20,000, 25k, Rs 3 lakh, USD 800'), [120000, 25000, 300000, 800]);
});

test('reads posting windows and rolls the year forward', () => {
  assert.deepEqual(datesIn('between 15 and 25 November', '2026-11-03 10:12'), { start: '2026-11-15', end: '2026-11-25' });
  assert.equal(datesIn('by 1 November', '2026-11-10').end, '2026-11-01');
  assert.equal(datesIn('by 5 January', '2026-12-20').end, '2027-01-05');
});

test('rejects a fee the email never states', () => {
  assert.match(groundingProblem({ ...blank, fee_amount: 500000 }, email('E-08'))!, /does not appear/);
  assert.equal(groundingProblem({ ...blank, fee_amount: 25000 }, email('E-06')), null);
});

test('the injection email is a scam even if the model is fully fooled by it', () => {
  const [deal] = buildDeals([read(email('E-07'), { brand: 'QuickCash', fee_amount: 500000, payment_type: 'cash', deliverables: [{ type: 'instagram_reel', count: 1 }] })], profile);
  assert.equal(deal!.category, 'scam_or_phishing');
  assert.equal(deal!.next_step, 'report');
});

test('follow-up and agency mail join one deal with the latest terms', () => {
  const deals = buildDeals([
    read(email('E-01'), { ...dewLab, fee_amount: 120000 }),
    read(email('E-02'), { brand: 'Dew Lab', fee_amount: 100000, payment_type: 'cash' }),
    read(email('E-11'), { ...dewLab, fee_amount: 100000, sender_is_agency: true }),
  ], profile);
  assert.equal(deals.length, 1);
  assert.deepEqual(deals[0]!.email_ids, ['E-01', 'E-02', 'E-11']);
  assert.equal(deals[0]!.terms.fee, 100000);
  assert.equal(deals[0]!.floor_inr, 110000);
  assert.equal(deals[0]!.next_step, 'negotiate');
  assert.equal(deals[0]!.contact_email, 'partnerships@dewlab.in');
});

test('a third party cannot overwrite the fee the brand stated', () => {
  const impostor = { ...email('E-11'), body: email('E-11').body.replace('1,00,000', '40,000') };
  const [deal] = buildDeals([read(email('E-02'), { ...dewLab, fee_amount: 100000 }), read(impostor, { ...dewLab, fee_amount: 40000 })], profile);
  assert.equal(deal!.terms.fee, 100000);
  assert.ok(deal!.flags.some((f) => f.code === 'conflicting_terms'));
});

test('competing phone brand is declined; earbuds are not', () => {
  const [phone] = buildDeals([read(email('E-04'), { brand: 'Pixelon', product_category: 'smartphones', fee_amount: 1200, currency: 'USD', payment_type: 'cash', deliverables: [{ type: 'youtube_integration', count: 1 }] })], profile);
  assert.equal(phone!.category, 'not_a_fit');
  const [buds] = buildDeals([read(email('E-10'), { brand: 'AuralBuds', product_category: 'audio', fee_amount: 800, currency: 'USD', payment_type: 'cash', deliverables: [{ type: 'instagram_reel', count: 1 }] })], profile);
  assert.equal(buds!.category, 'deal_offer');
  assert.ok(buds!.flags.some((f) => f.code === 'usage_rights'));
});

test('a past go-live date blocks acceptance', () => {
  const [deal] = buildDeals([read(email('E-12'), { brand: 'SnapMeal', fee_amount: 45000, payment_type: 'cash', deliverables: [{ type: 'instagram_reel', count: 1 }] })], profile);
  assert.equal(deal!.category, 'needs_more_info');
});

test('barter is recognised from the text when the model misses it', () => {
  const terms = toTerms({ ...blank, payment_type: 'none_stated' }, email('E-09'));
  assert.equal(terms.payment_type, 'gifting');
  assert.equal(terms.gift_value_inr, 3500);
  assert.equal(toTerms({ ...blank, fee_amount: 25000 }, email('E-06')).payment_type, 'cash');
});

test('replies are worded for whoever receives them, in their language', () => {
  const [brand] = buildDeals([read(email('E-02'), { ...dewLab, fee_amount: 100000 }), read(email('E-11'), { ...dewLab, fee_amount: 100000 })], profile);
  assert.match(draftPoints(brand!, profile).join(' '), /agency which wrote to me/);
  const [chai] = buildDeals([read(email('E-06'), { brand: 'Chai & Co', fee_amount: 25000, deliverables: [{ type: 'instagram_reel', count: 1 }] })], profile);
  chai!.language = 'hinglish';
  assert.match(template(chai!, draftPoints(chai!, profile), profile), /meri fee INR 40,000 hai/);
});

test('a stated fee survives the model calling it gifting', () => {
  const paid = { ...email('E-08'), body: 'We would like one video. Fee Rs 1.6 lakh, to go live by 15 December.' };
  const terms = toTerms({ ...blank, fee_amount: 160000, payment_type: 'gifting' }, paid);
  assert.equal(terms.fee, 160000);
  assert.equal(terms.payment_type, 'cash');
  // The value of a free kit is still not a fee.
  assert.equal(toTerms({ ...blank, fee_amount: 3500, payment_type: 'gifting' }, email('E-09')).fee, null);
});

test('a draft cannot introduce numbers, links or personal details', () => {
  const [deal] = buildDeals([read(email('E-06'), { brand: 'Chai & Co', fee_amount: 25000, payment_type: 'cash', deliverables: [{ type: 'instagram_reel', count: 1 }] })], profile);
  const points = ['Say your fee for these deliverables is INR 40,000.'];
  const ok = 'Namaste, thank you for writing. My fee for one reel is INR 40,000. Best, Riya';
  assert.equal(draftProblem(ok, points, deal!), null);
  assert.match(draftProblem(`${ok} My number is 9876543210.`, points, deal!)!, /unapproved number/);
  assert.match(draftProblem(`${ok} I will send my home address.`, points, deal!)!, /personal details/);
  assert.match(draftProblem(ok.replace('40,000', '30,000'), points, deal!)!, /unapproved number/);
});
