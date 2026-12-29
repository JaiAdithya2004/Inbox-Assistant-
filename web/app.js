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
const inr = (n) => (n === null ? null : `INR ${n.toLocaleString('en-IN')}`);
const title = (d) => (d.category !== 'scam_or_phishing' && d.terms.brand) || d.contact_email;

function show(deal, emails) {
  for (const b of document.querySelectorAll('nav button')) b.ariaCurrent = String(b.dataset.id === deal.id);
  const t = deal.terms;
  const rows = [
    ['Category', words(deal.category)],
    ['Next step', words(deal.next_step)],
    ['Contact', deal.contact_email],
    ['Offer', deal.offer_inr === null ? (t.payment_type === 'gifting' ? `Product (${inr(t.gift_value_inr) ?? 'value not stated'})` : null) : `${inr(deal.offer_inr)}${t.currency === 'USD' ? ` (USD ${t.fee})` : ''}`],
    ['Your rate', inr(deal.floor_inr)],
    ['Deliverables', t.deliverables.map((d) => `${d.count} × ${words(d.type)}`).join(', ')],
    ['Payment', words(t.payment_type)],
    ['Dates', [t.start_date, t.deadline].filter(Boolean).join(' to ')],
    ['Usage', t.usage_perpetual ? 'perpetual' : t.usage_months && `${t.usage_months} months`],
    ['Changes', deal.history.join('; ')],
  ].filter(([, v]) => v);

  const detail = document.getElementById('detail');
  detail.replaceChildren(el('h2', { textContent: title(deal) }));
  if (deal.category === 'scam_or_phishing') {
    detail.append(el('p', { className: 'warn', textContent: 'Likely a scam. Do not reply, pay, click or share anything. Report it in your mail app.' }));
  }
  detail.append(el('dl', {}, ...rows.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])));
  if (deal.flags.length) {
    detail.append(el('h3', { textContent: 'Risks' }), el('ul', {}, ...deal.flags.map((f) => el('li', {}, el('strong', { textContent: `${words(f.code)}: ` }), f.reason))));
  }
  if (deal.draft) {
    const box = el('textarea', { value: deal.draft.text, ariaLabel: 'Draft reply' });
    const copy = el('button', { textContent: 'Copy draft' });
    copy.onclick = async () => {
      await navigator.clipboard.writeText(box.value);
      copy.textContent = 'Copied';
    };
    detail.append(el('h3', { textContent: 'Draft reply (not sent)' }), box, el('div', {}, copy));
  }
  detail.append(el('h3', { textContent: 'Emails' }));
  for (const id of deal.email_ids) {
    const e = emails.find((x) => x.id === id);
    detail.append(el('p', {}, el('strong', { textContent: `${e.id} · ${e.subject}` }), el('br'), `${e.from}, ${e.received_at}`), el('pre', { textContent: e.body }));
  }
}

async function load() {
  const response = await fetch('/api/results');
  if (!response.ok) {
    document.getElementById('today').textContent = await response.text();
    return;
  }
  const { today, emails, deals } = await response.json();
  document.getElementById('today').textContent = `As of ${today} · ${emails.length} emails · ${deals.length} items`;
  const list = document.getElementById('list');
  for (const [category, label] of GROUPS) {
    const items = deals.filter((d) => d.category === category);
    if (!items.length) continue;
    list.append(el('h2', { textContent: `${label} (${items.length})` }));
    for (const d of items) {
      const button = el('button', { className: category }, title(d), el('small', { textContent: `${words(d.next_step)} · ${d.email_ids.join(', ')}` }));
      button.dataset.id = d.id;
      button.onclick = () => show(d, emails);
      list.append(button);
    }
  }
  const first = list.querySelector('button');
  first?.click();
}
load();
