import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createLlm } from './model/llm.ts';
import { profileWarnings } from './deals/profile.ts';
import { loadInbox, loadProfile, processInbox } from './pipeline.ts';
import { summarise } from './output/summary.ts';

const { values } = parseArgs({
  options: {
    inbox: { type: 'string', default: join('data', 'inbox.json') },
    profile: { type: 'string', default: join('data', 'creator_profile.json') },
    out: { type: 'string', default: 'out' },
    'no-cache': { type: 'boolean', default: false },
  },
});

const llm = createLlm({ useCache: !values['no-cache'] });
const profile = loadProfile(values.profile);
const emails = loadInbox(values.inbox);
for (const w of profileWarnings(profile)) console.error(`Warning: ${w}`);
console.error(`Model: ${llm.name} (cached answers are reused)`);
const { deals } = await processInbox(llm, emails, profile, { log: (s) => console.error(`  ${s}`) });

const summary = summarise(deals, profile);
mkdirSync(values.out, { recursive: true });
writeFileSync(join(values.out, 'summary.md'), summary);
writeFileSync(join(values.out, 'results.json'), JSON.stringify({ today: profile.today, emails, deals }, null, 2));

console.log(summary);
const fresh = llm.calls.filter((c) => !c.cached).length;
console.log(`${llm.calls.length} model calls (${fresh} live, ${llm.calls.length - fresh} cached). Wrote ${values.out}/summary.md and ${values.out}/results.json`);
