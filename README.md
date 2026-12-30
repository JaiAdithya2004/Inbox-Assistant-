# Brand Deal Inbox Assistant

Reads a creator's brand inbox and says what each email is, what the deal says, what is risky and what to do next. Drafts replies for the creator to review. Nothing is sent.

![The viewer showing the Dew Lab deal, its risks and a draft reply](docs/screenshot.png)

## Run it

Needs Node 24 or newer.

```bash
npm install
npm run demo       # process the inbox, then open http://localhost:3000
```

Or step by step:

```bash
npm start          # writes out/summary.md and out/results.json
npm run web        # viewer at http://localhost:3000
npm test
npm run eval       # writes eval/report-<model>.md; add -- --out eval/report.md to overwrite the committed one
```

Model answers for the committed data are cached in `llm-cache/`, so these commands need no key and no local model. To call a model on new or changed input, copy `.env.example` to `.env` and either:

- add a free `GEMINI_API_KEY`, or
- leave it empty and run [Ollama](https://ollama.com) with `ollama pull qwen3.5:4b`.

Add `--no-cache` to force live calls.

### A different creator and inbox

No code changes are needed. `examples/other-creator/` has a second creator (other rates, rules, exclusivity, exchange rate and usage terms) with 5 emails:

```bash
node src/cli.ts --inbox examples/other-creator/inbox.json --profile examples/other-creator/creator_profile.json --out out/other-creator
```

Expected answers were decided before the model ran. At first the tool declined whatever the model said broke a rule, and 4 of 5 were right: a phone offer (X-05) was declined as "alcohol or tobacco". A wrong decline loses paid work, so a conflict that only the model sees is now shown as "please check" and left to the creator. The cost is that the beer (X-02) and protein (X-03) offers are no longer declined either: they are flagged the same way. So on category and next step this run now matches the expected answers on 2 of 5 (X-01, X-04). X-04 also came out with no brand name.

## Design

**The model reads language. Code makes every decision that has to be right.**

| Step | Who | What |
|---|---|---|
| Extract | Model, one email per call | Brand, contact, deliverables, fee, usage rights, product category |
| Check | Code | Schema; the fee must appear in the email; dates, language and barter are read from the text |
| Group | Code | By sender and brand; agency mail joins the brand's thread |
| Flag | Code | Rates, exchange rate, exclusivity, content rules, scams, usage, dates |
| Decide | Code | Category, then next step |
| Draft | Code picks the points, model words them, code checks | Falls back to a template |
| Summarise | Code | What needs attention today |

Why split it this way:

- "Is INR 1,00,000 below the rate for 2 reels and 3 stories?" is arithmetic. A model that gets it right most of the time is not good enough for money.
- A rule's reason can be shown to the creator and unit-tested.
- A different model can be swapped in without changing any decision logic.

### Untrusted email

- The model has no tools. It returns JSON in a fixed shape that has no field for category or action.
- Each email is read alone, so one email cannot influence how another is read.
- Code detects injection text itself. E-07 is reported as a scam even if the model is completely fooled (there is a test for this).
- Scam and spam emails never join a deal. The latest stated fee wins; if someone other than the brand changes the brand's figure, it is applied but flagged to confirm, and the next step becomes negotiate. When one email says "X instead of Y" or "from Y to X", the code takes X; other wordings with two prices rely on the model.
- Reply points are built from checked fields, never from the sender's sentences. A draft that adds a number, link or personal detail is replaced by a template. Greeting and sign-off are written by code.
- The web page inserts email text as text only, makes no links, sends a strict Content-Security-Policy and listens on localhost.

### What comes from the profile

Rates, exchange rate, included usage months, exclusivity, content rules, name and date are all read from the profile. No email ID, brand or expected answer is in the processing code.

- Gambling and crypto rules, and exclusivity in a category the model already labels, are checked by code.
- Any other rule or exclusivity is put to the model in a separate call per email. The model can be wrong here, so its answer never declines an offer by itself: it asks the creator to check.
- The exchange rate and usage months are read from sentences in the profile ("1 USD = 90 INR", "6 months"). If they are worded differently, the code assumes 84 and 3 and prints a warning, also shown at the top of the summary.
- Only Instagram and YouTube deliverables, and only INR and USD, are understood.

Limits: the scam and injection checks are English keyword patterns and are easy to evade. A scam worded politely can get past them. The product and contact names in a draft still come from the model's reading of the email. The local model reads at most 4,096 tokens, so a very long thread is cut off without warning.

### Judgment calls

- **BrewBox (barter)** is a `deal_offer` to negotiate, not to accept: it is a real offer, far below rate.
- **SnapMeal (date already passed)** is `needs_more_info`: the brand probably mistyped, so ask.
- **Dew Lab's agency** is grouped with the brand but flagged: confirm with Dew Lab before sending GST details.
- **LuckyPlay11 (fantasy sports)** is `not_a_fit`, not a scam: it breaks a rule but nothing shows it is fraudulent.
- **Grouping** is by brand, so two separate campaigns from one brand in the same product category would be merged. That is a known gap.

## Evaluation

Model: `qwen3.5:4b` on Ollama, running on a CPU. Full tables and every miss: [eval/report.md](eval/report.md), and [eval/report-first-pass.md](eval/report-first-pass.md) for the first version.

The answers are in [eval/expected.json](eval/expected.json), written before any model ran. "Model only" is one prompt per email with the whole profile and the earlier emails, asking for the answers directly.

| Set | System | Category | Next step | Fields | Flag precision | Flag recall | Grouping |
|---|---|---|---|---|---|---|---|
| 15 inbox emails | **model + code** | **15/15** | **15/15** | 47/48 | 96% | 100% | 15/15 |
| 15 inbox emails | model only | 11/15 | 9/15 | 46/48 | 33% | 28% | 1/15 |
| 6 unseen emails, before the fee fix | **model + code** | **5/6** | **4/6** | 12/16 | 63% | 100% | 6/6 |
| 6 emails, after the fee fix (one no longer unseen) | model + code | 5/6 | 5/6 | 15/16 | 63% | 100% | 6/6 |
| 6 unseen emails | model only | 2/6 | 3/6 | 16/16 | 11% | 20% | 3/6 |

**Do not read 15/15 as accuracy on new mail.** I wrote the rules with those 15 emails in view, then fixed them after seeing the first run. The unseen set, before the fee fix, is the better guide, and it is small and was written by the same author as the rules, so real mail will be harder still.

### First version, and what changed

The first run scored 13/14 on category and next step (the answer key had left out E-11; it was added afterwards with the answers already recorded for its deal). What it got wrong:

| Problem | Fix |
|---|---|
| A barter offer (E-09) was marked spam | Mail asking for deliverables is not spam; barter is also detected from the text |
| The model reported requests for bank details that were not there | The model can no longer add that evidence; only the text can |
| Drafts greeted the creator instead of the sender | Code writes the greeting and drops the creator's own name |
| Payment type often missing | Derived from the fee |
| The Hinglish email got an English reply | Language read from the text; template used if the model answers in English |

### Fixed after the unseen set was scored

**A paid offer was read as free product (H-01).** The model's first answer invented a gift value, code rejected it and asked again, and the second answer had the right fee but labelled it "gifting". Code trusted the label and dropped "Rs 1.6 lakh". This was the worst failure, because it hid real money. A stated fee now beats the model's label.

Because I fixed it after seeing the result, H-01 no longer counts as unseen. The honest unseen score is the "before" row. Before: [eval/report-before-fee-fix.md](eval/report-before-fee-fix.md). After: [eval/report.md](eval/report.md).

### What it still gets wrong

- **An advert called a scam (unseen H-04).** "Buy 10k followers" was read by the model as asking the creator to pay. The safe direction, but the wrong label.
- **E-05 reels.** The model recorded "2 reels and a YouTube shoutout" as 2 shoutouts. The decision (decline) is unaffected.
- **Extra flag on E-07** (suspicious domain) that the answer key did not list. It is arguably right.
- **Brand names** can pick up extra words ("Paperleaf notebooks"), which would split a deal across groups.
- **Drafts** from a 4B model are stiff and need a read-through. Hinglish replies usually come from the template.

The model-only grouping score of 1/15 comes from answers that linked emails to most of those before them, which chained the inbox together. It shows how fragile model grouping is, not that every pairing was wrong.

### Not measured

- **Gemini.** The code path follows the current API docs but has never been run, because no key was available. Treat it as untested.
- **Run-to-run variation.** One run per email, at temperature 0.
- **Draft quality.** Code checks safety; no score for tone.

## Cost, time and scale

Cost so far: nothing. The model runs locally.

| Measured (`qwen3.5:4b`, CPU only) | Per call |
|---|---|
| Extraction, every email | about 42 s, ~200 input and ~200 output tokens reported by Ollama |
| Draft, about 6 in 10 emails | about 20 s |

**At 1,000 emails a day, this laptop is not enough.** Roughly 1,000 × 42 s plus 600 × 20 s is 15 hours of continuous compute, with no headroom for retries or peaks.

A hosted model is the practical route. **Estimate, not measured:** assume 1,000 input and 250 output tokens per extraction (the schema adds input that Ollama's count does not show) and 300 and 100 per draft. At the paid price for `gemini-3.5-flash-lite` when checked ($0.30 per million input tokens, $2.50 per million output, [pricing](https://ai.google.dev/gemini-api/docs/pricing)), that is about $0.0011 per email, or roughly $1.10 a day. The free tier's limits are shown only inside AI Studio, and Google may use free-tier content to improve its products, so real creators' mail should go on the paid tier.

What else 1,000 a day needs:

- A queue with several calls in parallel, with backoff on rate limits.
- Process only new mail, and store deals so a follow-up updates an existing one.
- Run the cheap scam and spam rules first and skip the model where they are certain.
- Draft only when the creator opens a deal.
- Log model failures and sample decisions for review.

## With another week

- Read real mail: Gmail API (read-only), threads, attachments and PDF briefs.
- Group by thread and campaign, not just brand, and remember deals between runs.
- Check sender authentication (SPF, DKIM, DMARC) and domain age instead of guessing from the domain's spelling.
- A much larger test set of real, consented emails, labelled by someone who did not write the rules.
- Let the creator correct a result in the web page and add each correction to the test set.
- Give the profile explicit fields for the exchange rate and usage months, and test model-checked rules on many more cases.

## How AI coding tools were used

I built this with Claude Code (Claude Sonnet 5.6), and it did most of the writing.

| Me | Claude Code |
|---|---|
| Chose the model setup, the small web app and how the answer key would be produced | Proposed the design and the plan |
| Approved the plan, including the judgment calls above | Wrote the code, tests, answer key, unseen emails and this README |
| | Ran the evaluation, found the failures and fixed them |

So the answer key and the unseen emails were written by the same AI that wrote the rules. That is a real weakness in the evaluation.
