// Money and dates are read by code, so a model slip cannot change a number silently.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, crore: 1e7 };

/** Every number in the text, with suffixes applied: "1,20,000" -> 120000, "25k" -> 25000, "3 lakh" -> 300000. */
export function amountsIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakhs?|lac|crore)?\b/gi)) {
    const n = Number(m[1]!.replace(/,/g, ''));
    out.push(Math.round(n * (m[2] ? SCALE[m[2].toLowerCase()]! : 1)));
  }
  return out;
}

/** "1,40,000 instead of 1,20,000" or "from 1,20,000 to 1,40,000": the price that was replaced and the one that replaces it. */
export function revisedAmount(text: string): { old: number; now: number } | null {
  const amount = String.raw`(?:(?:rs\.?|inr|usd|\u20b9|\$)\s*)?(\d[\d,]*(?:\.\d+)?(?:\s*(?:k|thousand|lakhs?|lac|crore)\b)?)`;
  const patterns: [string, 'oldFirst' | 'newFirst'][] = [
    [String.raw`\bfrom\s+${amount}\s+to\s+${amount}`, 'oldFirst'],
    [String.raw`${amount}\s*,?\s+(?:instead of|rather than)\s+${amount}`, 'newFirst'],
    [String.raw`\b(?:instead of|rather than)\s+${amount}[^.\d$\u20b9]{0,40}?${amount}`, 'oldFirst'],
  ];
  for (const [source, order] of patterns) {
    const m = text.match(new RegExp(source, 'i'));
    if (!m) continue;
    const [a, b] = [amountsIn(m[1]!)[0]!, amountsIn(m[2]!)[0]!];
    return order === 'oldFirst' ? { old: a, now: b } : { old: b, now: a };
  }
  return null;
}

export function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * Reads "15 and 25 November", "15-25 November" and "10 December".
 * A missing year is the year the email arrived, rolled forward if that would be over six months in the past.
 */
export function datesIn(text: string, receivedAt: string): { start: string | null; end: string | null } {
  const month = MONTHS.join('|');
  const re = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–|to|and)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?\\s+(${month})(?:\\s+(\\d{4}))?`, 'gi');
  const received = receivedAt.slice(0, 10);
  const found: string[] = [];
  let start: string | null = null;
  for (const m of text.matchAll(re)) {
    const mm = String(MONTHS.indexOf(m[3]!.toLowerCase()) + 1).padStart(2, '0');
    const iso = (day: string) => {
      let year = Number(m[4] ?? received.slice(0, 4));
      const date = () => `${year}-${mm}-${day.padStart(2, '0')}`;
      if (!m[4] && daysBetween(date(), received) > 183) year += 1;
      return date();
    };
    if (m[2]) {
      start ??= iso(m[1]!);
      found.push(iso(m[2]));
    } else {
      found.push(iso(m[1]!));
    }
  }
  return { start, end: found.sort().at(-1) ?? null };
}
