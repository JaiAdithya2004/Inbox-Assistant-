// Email content is untrusted: everything is added as text, never as HTML, and nothing becomes a link.
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const GROUPS = [
  ['deal_offer', 'Offers'],
  ['needs_more_info', 'Need details'],
  ['not_a_fit', 'Not a fit'],
  ['scam_or_phishing', 'Scams: do not reply'],
  ['spam', 'Spam'],
];
const words = (s) => s.replaceAll('_', ' ');
const sentence = (s) => words(s).replace(/^./, (c) => c.toUpperCase());
const inr = (n) => (n === null ? null : `INR ${n.toLocaleString('en-IN')}`);
const title = (d) => (d.category !== 'scam_or_phishing' && d.terms.brand) || d.contact_email;
const section = (heading, ...children) => el('section', {}, el('h3', { textContent: heading }), ...children);
const rows = (pairs) => el('dl', {}, ...pairs.filter(([, v]) => v).flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })]));
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function show(deal, emails) {
  for (const b of document.querySelectorAll('nav button')) b.ariaCurrent = String(b.dataset.id === deal.id);
  const t = deal.terms;
  const mail = deal.email_ids.map((id) => emails.find((x) => x.id === id));
  // Internal email IDs mean nothing to the reader, so they are shown as dates.
  const dated = (text) => mail.reduce((s, e) => s.replaceAll(e.id, e.received_at.slice(0, 10)), text);
  const scam = deal.category === 'scam_or_phishing';

  const detail = document.getElementById('detail');
  detail.replaceChildren(
    el('h2', { className: 'title', textContent: title(deal) }),
    el('p', { className: `status ${deal.category}`, textContent: `${sentence(deal.category)} · Next step: ${words(deal.next_step)}` }),
  );
  if (scam) detail.append(el('p', { className: 'warn', textContent: 'Likely a scam. Do not reply, pay, click or share anything. Report it in your mail app.' }));
  if (deal.flags.length) {
    detail.append(section('Risks', el('ul', {}, ...deal.flags.map((f) => el('li', {}, el('b', { textContent: sentence(f.code) }), dated(f.reason))))));
  }

  detail.append(section('Details', rows([
    // A scam's "offer" is made up, so it is not compared with the creator's rate.
    ['Offer', scam || deal.offer_inr === null ? null : `${inr(deal.offer_inr)}${t.currency === 'USD' ? ` (USD ${t.fee})` : ''}`],
    ['Your rate', scam ? null : inr(deal.floor_inr)],
    ['Contact', deal.contact_email],
    ['Product', t.product],
    ['Deliverables', t.deliverables.map((d) => `${d.count} × ${words(d.type)}`).join(', ')],
    ['Payment', t.payment_type === 'gifting' ? `Product only (${inr(t.gift_value_inr) ?? 'value not stated'})` : words(t.payment_type)],
    ['Dates', [t.start_date, t.deadline].filter(Boolean).join(' to ')],
    ['Usage', t.usage_perpetual ? 'Perpetual' : t.usage_months && `${t.usage_months} months`],
    ['Changes', dated(deal.history.join('; '))],
  ])));

  if (deal.draft) {
    const box = el('textarea', { value: deal.draft.text, ariaLabel: 'Draft reply' });
    const copy = el('button', { type: 'button', textContent: 'Copy draft' });
    copy.onclick = async () => {
      await navigator.clipboard.writeText(box.value);
      copy.textContent = 'Copied';
    };
    detail.append(section('Draft reply', box, el('div', { className: 'actions' }, copy, 'Nothing is sent.')));
  }

  detail.append(section(count(mail.length, 'email'), ...mail.map((e, i) =>
    el('details', { open: i === mail.length - 1 },
      el('summary', { textContent: e.subject }, el('span', { textContent: `${e.from} · ${e.received_at}` })),
      el('pre', { textContent: e.body })))));
  document.querySelector('main').scrollTop = 0;
}

function stats(deals) {
  const offers = deals.filter((d) => d.category === 'deal_offer');
  const total = offers.reduce((sum, d) => sum + (d.offer_inr ?? 0), 0);
  document.getElementById('stats').textContent = `${count(offers.length, 'offer')} · ${inr(total)}`;
}

async function load() {
  const response = await fetch('/api/results');
  if (!response.ok) {
    document.getElementById('today').textContent = await response.text();
    return;
  }
  const { today, emails, deals } = await response.json();
  document.getElementById('today').textContent = `As of ${today} · ${count(emails.length, 'email')}`;
  stats(deals);
  const list = document.getElementById('list');
  for (const [category, label] of GROUPS) {
    const items = deals.filter((d) => d.category === category);
    if (!items.length) continue;
    list.append(el('h2', { textContent: label }));
    for (const d of items) {
      const button = el('button', { type: 'button' },
        el('span', { textContent: title(d) }),
        el('small', { textContent: d.email_ids.length > 1 ? count(d.email_ids.length, 'email') : '' }));
      button.dataset.id = d.id;
      button.onclick = () => show(d, emails);
      list.append(button);
    }
  }
  const first = deals.find((d) => d.category === 'deal_offer') ?? deals[0];
  if (first) show(first, emails);
}
load();
