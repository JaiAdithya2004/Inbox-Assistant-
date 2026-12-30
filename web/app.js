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
const HIGH_RISK = ['prompt_injection', 'pay_to_join', 'credential_phishing', 'personal_data_request', 'suspicious_domain', 'exclusivity_conflict', 'content_rule'];

const words = (s) => s.replaceAll('_', ' ');
const sentence = (s) => words(s).replace(/^./, (c) => c.toUpperCase());
const inr = (n) => (n === null ? null : `INR ${n.toLocaleString('en-IN')}`);
const title = (d) => (d.category !== 'scam_or_phishing' && d.terms.brand) || d.contact_email;
const avatar = (d, extra = '') => el('span', { className: `avatar ${d.category} ${extra}`, textContent: title(d).charAt(0).toUpperCase(), ariaHidden: 'true' });
const pill = (text, category) => el('span', { className: `pill ${category}`, textContent: text });
const card = (heading, ...children) => el('section', { className: 'card' }, el('h3', { textContent: heading }), ...children);

function moneyCard(deal) {
  const top = Math.max(deal.offer_inr ?? 0, deal.floor_inr ?? 0);
  const bar = (label, value, fill) => {
    const track = el('i');
    track.style.setProperty('--size', `${Math.round((100 * value) / top)}%`);
    track.style.setProperty('--fill', fill);
    return el('div', { className: 'bar' }, el('span', { textContent: label }), track, el('b', { textContent: inr(value) }));
  };
  const short = deal.offer_inr !== null && deal.floor_inr !== null && deal.offer_inr < deal.floor_inr;
  const rows = [];
  if (deal.offer_inr !== null) rows.push(bar('Offer', deal.offer_inr, short ? 'var(--amber)' : 'var(--green)'));
  if (deal.floor_inr !== null) rows.push(bar('Your rate', deal.floor_inr, 'var(--accent)'));
  return rows.length ? card('Money', ...rows) : null;
}

function show(deal, emails) {
  for (const b of document.querySelectorAll('nav button')) b.ariaCurrent = String(b.dataset.id === deal.id);
  const t = deal.terms;
  const facts = [
    ['Contact', deal.contact_email],
    ['Product', t.product],
    ['Deliverables', t.deliverables.map((d) => `${d.count} × ${words(d.type)}`).join(', ')],
    ['Payment', t.payment_type === 'gifting' ? `Product only (${inr(t.gift_value_inr) ?? 'value not stated'})` : words(t.payment_type)],
    ['Quoted in USD', t.currency === 'USD' ? `USD ${t.fee}` : null],
    ['Dates', [t.start_date, t.deadline].filter(Boolean).join(' to ')],
    ['Usage', t.usage_perpetual ? 'Perpetual' : t.usage_months && `${t.usage_months} months`],
    ['Changes', deal.history.join('; ')],
  ].filter(([, v]) => v);

  const detail = document.getElementById('detail');
  detail.replaceChildren(
    el('section', { className: `card head ${deal.category}` },
      avatar(deal, 'big'),
      el('div', {}, el('h2', { textContent: title(deal) }), el('p', { textContent: `Emails ${deal.email_ids.join(', ')}` })),
      el('div', { className: 'pills' }, pill(sentence(deal.category), deal.category), pill(`Next: ${words(deal.next_step)}`, deal.category)),
    ),
  );
  if (deal.category === 'scam_or_phishing') {
    detail.append(el('p', { className: 'warn', textContent: 'Likely a scam. Do not reply, pay, click or share anything. Report it in your mail app.' }));
  }
  if (deal.flags.length) {
    detail.append(card('Risks', ...deal.flags.map((f) =>
      el('div', { className: `risk ${HIGH_RISK.includes(f.code) ? 'high' : 'medium'}` }, el('b', { textContent: sentence(f.code) }), f.reason))));
  }
  // A scam's "offer" is made up, so it is not compared with the creator's rate.
  const money = deal.category === 'scam_or_phishing' ? null : moneyCard(deal);
  if (money) detail.append(money);
  detail.append(card('Details', el('dl', {}, ...facts.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))))));

  if (deal.draft) {
    const box = el('textarea', { value: deal.draft.text, ariaLabel: 'Draft reply' });
    const copy = el('button', { type: 'button', textContent: 'Copy draft' });
    copy.onclick = async () => {
      await navigator.clipboard.writeText(box.value);
      copy.textContent = 'Copied';
    };
    detail.append(card('Draft reply', box, el('div', { className: 'actions' }, copy, 'Nothing is sent. Check it before you use it.')));
  }

  detail.append(card('Emails', ...deal.email_ids.map((id, i) => {
    const e = emails.find((x) => x.id === id);
    return el('details', { open: i === deal.email_ids.length - 1 },
      el('summary', { textContent: e.subject }, el('span', { textContent: `${e.id} · ${e.from} · ${e.received_at}` })),
      el('pre', { textContent: e.body }));
  })));
}

function stats(deals) {
  const offers = deals.filter((d) => d.category === 'deal_offer');
  const count = (category) => deals.filter((d) => d.category === category).length;
  const tiles = [
    [inr(offers.reduce((sum, d) => sum + (d.offer_inr ?? 0), 0)), 'Cash in open offers', 'var(--green)'],
    [offers.length, 'Offers to answer', 'var(--accent)'],
    [count('needs_more_info'), 'Need more details', 'var(--amber)'],
    [count('scam_or_phishing'), 'Scams to report', 'var(--red)'],
  ];
  document.getElementById('stats').replaceChildren(...tiles.map(([value, label, tone]) => {
    const tile = el('div', { className: 'stat' }, el('b', { textContent: value }), el('span', { textContent: label }));
    tile.style.setProperty('--tone', tone);
    return tile;
  }));
}

async function load() {
  const response = await fetch('/api/results');
  if (!response.ok) {
    document.getElementById('today').textContent = await response.text();
    return;
  }
  const { today, emails, deals } = await response.json();
  document.getElementById('today').textContent = `As of ${today} · ${emails.length} emails grouped into ${deals.length} items`;
  stats(deals);
  const list = document.getElementById('list');
  for (const [category, label] of GROUPS) {
    const items = deals.filter((d) => d.category === category);
    if (!items.length) continue;
    list.append(el('h2', { textContent: `${label} · ${items.length}` }));
    for (const d of items) {
      const sub = d.offer_inr !== null && category === 'deal_offer' ? inr(d.offer_inr) : d.email_ids.join(', ');
      const button = el('button', { type: 'button' },
        avatar(d),
        el('span', {}, el('strong', { textContent: title(d) }), el('small', { textContent: sub })),
        pill(sentence(d.next_step), category));
      button.dataset.id = d.id;
      button.onclick = () => {
        show(d, emails);
        scrollTo({ top: 0, behavior: 'smooth' });
      };
      list.append(button);
    }
  }
  const first = deals.find((d) => d.category === 'deal_offer') ?? deals[0];
  if (first) show(first, emails);
}
load();
