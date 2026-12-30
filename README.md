# Brand Deal Inbox Assistant

Reads a creator's brand inbox and tells them what each email is, what the deal says, what is risky and what to do next. It drafts replies for the creator to check. Nothing is sent.

![The viewer showing a deal, its risks and a draft reply](docs/screenshot.png)

An injection attempt, reported as a scam with no draft:

![An email with instructions aimed at an AI tool, flagged as a scam](docs/scam.png)

A Hinglish email gets a Hinglish draft:

![A draft reply in Hinglish for a tea brand](docs/hinglish.png)

A second creator on the same code (example data), with a rule the model is unsure about:

![A beer offer marked "please check" for a creator with a no-alcohol rule](docs/other-creator.png)

## Run it

You need Node 24 or newer.

```bash
npm install
npm run demo      # processes the inbox, then serves http://localhost:3000
```

Other commands:

```bash
npm start         # writes out/summary.md and out/results.json
npm run web       # viewer only
npm test
npm run eval      # writes eval/report-<model>.md
```

No API key or local model is needed for the data in this repo, because the model's answers are saved in `llm-cache/`. For new input, copy `.env.example` to `.env` and either add a free `GEMINI_API_KEY`, or leave it empty and run [Ollama](https://ollama.com) (`ollama pull qwen3.5:4b`). Add `--no-cache` to force fresh calls.

## Layout

```
src/
  cli.ts, server.ts, pipeline.ts, types.ts
  model/    calls to the model and reading its answers
  deals/    parsing, rules, grouping and decisions (no model here)
  output/   draft replies and the summary
web/        the viewer
data/       the given inbox and creator profile
examples/   a second creator and inbox
eval/       expected answers, evaluation script and reports
test/       unit tests
```

## The model

| | |
|---|---|
| Model used for every result here | `qwen3.5:4b` (3.3 GB download) |
| Where it runs | Locally in [Ollama](https://ollama.com), on a laptop CPU. No email leaves the machine |
| Settings | Temperature 0, thinking off, 4,096-token window, answer forced into a JSON shape |
| What it is used for | Reading each email, wording replies, and checking profile rules that code cannot |
| Hosted option | `gemini-3.5-flash-lite` is used if `GEMINI_API_KEY` is set. It has not been run |

To run it locally: install Ollama, run `ollama pull qwen3.5:4b`, leave `GEMINI_API_KEY` empty and run `npm start -- --no-cache`.

## Design

The model reads the language. Plain code makes the decisions about money, dates and safety.

| Step | Done by | What happens |
|---|---|---|
| Read | Model, one email per call | Brand, contact, deliverables, fee, usage rights, product category |
| Check | Code | The answer must match a fixed shape and the fee must appear in the email |
| Group | Code | Emails from the same sender or brand become one deal; agencies join the brand |
| Flag | Code | Rates, exclusivity, content rules, scams, usage rights, dates |
| Decide | Code | Category, then next step |
| Reply | Code picks the points, model words them | Code checks the draft and falls back to a template |

Whether 1,00,000 is below the rate for 2 reels and 3 stories is arithmetic, and it should be right every time. Rules in code can also be tested, can explain themselves, and stay the same if the model changes.

### Step by step

1. **Load** the inbox and creator profile, and check their shape (`pipeline.ts`, `types.ts`).
2. **Read** each email on its own with the model, which returns the facts as JSON (`model/extract.ts`).
3. **Check** that answer. A fee or gift value that is not in the email is rejected and asked again once; after that the email is marked for manual review. Dates and language are read by code.
4. **Flag** what one email shows by itself: scams, injected instructions, sender domain, content rules, exclusivity (`deals/rules.ts`).
5. **Group** emails into deals, oldest first, with the latest terms winning (`deals/group.ts`).
6. **Flag** the merged terms: below rate, usage rights, deadline passed, due within 3 days.
7. **Decide.** Category in this order: scam, spam, not a fit, needs more info, offer. Then the next step (`deals/decide.ts`).
8. **Draft** a reply where one makes sense, never for scams or spam, and check it (`output/draft.ts`).
9. **Report** to `out/summary.md`, `out/results.json` and the viewer (`output/summary.ts`, `web/`).

### Untrusted email

- The model has no tools, and its answer has no field for category or action.
- Each email is read on its own.
- Code looks for injected instructions itself, so E-07 is reported as a scam even if the model is fooled (there is a test).
- Scam and spam emails never join a deal.
- The latest fee wins. If someone other than the brand changes the brand's figure, it is applied, flagged, and the next step becomes negotiate. "X instead of Y" and "from Y to X" resolve to X in code.
- Reply points come from checked fields, not the sender's sentences. A draft with a new number, a link or personal details is replaced.
- The viewer shows email text as plain text, has no links, sets a strict Content-Security-Policy and listens on localhost only.

### Another creator

Rates, exchange rate, usage months, exclusivity, content rules, name and date all come from the profile, with no code changes:

```bash
node src/cli.ts --inbox examples/other-creator/inbox.json --profile examples/other-creator/creator_profile.json --out out/other-creator
```

Gambling and crypto rules, and exclusivity in a known product category, are checked by code. Any other rule is put to the model. The model can be wrong, so it never declines an offer by itself: it asks the creator to check.

This was tried on 5 example emails. At first a model-only match declined the offer, and 4 of 5 were right; a phone offer was declined as "alcohol or tobacco". After the change to "please check", the beer and protein offers are no longer declined either, so only 2 of 5 match the expected category and next step. I accepted that: asking is cheaper than losing paid work. One email also came out with no brand name.

### Judgment calls

- **BrewBox (barter):** a real offer far below rate, so negotiate.
- **SnapMeal (date already passed):** probably a typo, so ask for details.
- **Dew Lab's agency:** grouped with Dew Lab, but confirm with the brand before sharing GST details.
- **LuckyPlay11 (fantasy sports):** breaks a content rule, but nothing shows it is a scam.

## Evaluation

Model: `qwen3.5:4b` on Ollama, CPU only. Every miss is listed in [eval/report.md](eval/report.md). Expected answers are in [eval/expected.json](eval/expected.json) and were written before any model ran. "Model only" gives the model the profile and the emails and asks for the answers directly.

| Metric | What it measures |
|---|---|
| Category | Emails given the expected category |
| Next step | Emails given the expected next step |
| Fields | Expected details that match: brand, fee, currency, payment type, usage months, reels, stories. Case and punctuation are ignored |
| Flag precision | Of all risk flags raised, the share that were expected. Low means false alarms |
| Flag recall | Of all expected risk flags, the share that were raised. Low means missed risks |
| Grouping | Emails placed with exactly the expected other emails |

| Set | System | Category | Next step | Fields | Flag precision | Flag recall | Grouping |
|---|---|---|---|---|---|---|---|
| 15 inbox emails | model + code | 15/15 | 15/15 | 47/48 | 96% | 100% | 15/15 |
| 15 inbox emails | model only | 11/15 | 9/15 | 46/48 | 33% | 28% | 1/15 |
| 6 extra emails, first scoring | model + code | 5/6 | 4/6 | 12/16 | 63% | 100% | 6/6 |
| 6 extra emails, after one fix | model + code | 5/6 | 5/6 | 15/16 | 63% | 100% | 6/6 |
| 6 extra emails | model only | 2/6 | 3/6 | 16/16 | 11% | 20% | 3/6 |

15/15 is not the accuracy to expect on new mail. The rules were written with those emails in view and fixed after the first run. The "first scoring" row is the better guide, and even that is a small set written by the same author as the rules.

### What changed after testing

The first run scored 13/14 on category and next step ([report](eval/history/first-pass.md); E-11 had been left out of the expected answers).

| Problem | Fix |
|---|---|
| A barter offer was marked spam | Mail asking for deliverables is not spam |
| The model reported bank-detail requests that were not there | Only the email text can raise that flag |
| Drafts greeted the creator | Code writes the greeting |
| Payment type was often missing | Taken from the fee |
| A Hinglish email got an English reply | Language is read from the text |

On the extra emails, a paid offer of Rs 1.6 lakh was read as free product and the fee was dropped. A stated fee now wins over the model's label ([report before the fix](eval/history/before-fee-fix.md)).

### Known gaps

- The scam and injection checks are English keyword patterns. A politely worded scam can get past them.
- The sender's address is not verified.
- Two campaigns from one brand in the same product category are merged.
- Very long threads are cut off (4,096 tokens locally), and attachments are not read.
- Only Instagram and YouTube deliverables, INR and USD.
- A "buy followers" advert was labelled a scam instead of spam, and one "2 reels" request was recorded as shoutouts.
- Drafts from a small model are stiff and need a read-through.
- The Gemini path has never been run (no key). Run-to-run variation and draft tone were not measured.

## Cost, time and scale

Nothing was spent; the model runs locally.

| Measured on CPU | Per call |
|---|---|
| Reading an email | about 42 s, about 200 input and 200 output tokens as reported by Ollama |
| Drafting a reply (about 6 in 10 emails) | about 20 s |

At 1,000 emails a day that is about 15 hours of continuous work, too much for one laptop.

With a hosted model (estimate, not measured): 1,000 input and 250 output tokens to read, 300 and 100 to draft. At `gemini-3.5-flash-lite` paid prices when checked ($0.30 and $2.50 per million tokens, [pricing](https://ai.google.dev/gemini-api/docs/pricing)), that is about $0.0011 per email, or $1.10 a day. Real creators' mail should be on the paid tier, since Google may use free-tier content.

It would also need a queue with parallel calls and retries, processing of new mail only, stored deals, and drafting only when the creator opens a deal.

## With another week

- Read real mail through the Gmail API (read-only), including threads and PDF briefs.
- Verify senders (SPF, DKIM, DMARC) instead of judging the domain's spelling.
- Group by thread and campaign, and remember deals between runs.
- Test on a much larger set of real emails labelled by someone who did not write the rules.
- Let the creator correct results, and add the corrections to the tests.

## How AI coding tools were used

I used Claude Code (Claude Sonnet 5.6), and it did most of the writing.

| Me | Claude Code |
|---|---|
| Chose the model setup, a web app, and who would draft the expected answers | Proposed the design and plan |
| Approved the plan and judgment calls | Wrote the code, tests, expected answers, extra emails and this README |
| Asked for the latest price to win, rules that come from the profile, "please check" for uncertain rules, and the viewer's look | Built those changes, ran the evaluation and fixed the failures |

The same tool wrote the rules and the answers they are scored against. That is a real weakness in this evaluation.
