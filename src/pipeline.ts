import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { writeDraft } from './output/draft.ts';
import { readEmail } from './model/extract.ts';
import { buildDeals } from './deals/group.ts';
import type { Llm } from './model/llm.ts';
import { Email, Profile, type Deal, type ReadEmail } from './types.ts';

export const loadJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
export const loadInbox = (path: string) => z.array(Email).parse(loadJson(path));
export const loadProfile = (path: string) => Profile.parse(loadJson(path));

export async function processInbox(llm: Llm, emails: Email[], profile: Profile, options: { drafts?: boolean; log?: (s: string) => void } = {}) {
  const read: ReadEmail[] = [];
  // One email per call and one at a time: emails cannot influence each other, and free tiers stay within limits.
  for (const email of emails) {
    options.log?.(`reading ${email.id}`);
    read.push(await readEmail(llm, email, profile));
  }
  const deals: Deal[] = buildDeals(read, profile);
  if (options.drafts ?? true) {
    for (const deal of deals) {
      options.log?.(`drafting ${deal.id}`);
      deal.draft = await writeDraft(llm, deal, profile);
    }
  }
  return { read, deals };
}
