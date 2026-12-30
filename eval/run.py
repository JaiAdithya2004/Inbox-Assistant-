"""Scores the pipeline and a model-only baseline against the expected answers.

python eval/run.py                        uses saved answers where it can
python eval/run.py --no-cache --runs 3    live, to see run-to-run variation
"""
import argparse
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from inbox.model.extract import SYSTEM, wrap  # noqa: E402
from inbox.model.llm import Llm, load_env  # noqa: E402
from inbox.model.schema import SCHEMAS, check  # noqa: E402
from inbox.pipeline import clean_emails, load_inbox, load_json, load_profile, process_inbox  # noqa: E402


def pipeline(llm, emails, profile):
    reads, deals = process_inbox(llm, emails, profile, drafts=False)
    predictions = {}
    for read in reads:
        email_id, terms = read["email"]["id"], read["terms"]
        deal = next(d for d in deals if email_id in d["email_ids"])

        def count(kind):
            return sum(d["count"] for d in terms["deliverables"] if d["type"] == kind)

        predictions[email_id] = {
            "category": deal["category"], "next_step": deal["next_step"],
            "flags": [f["code"] for f in deal["flags"]], "group": deal["email_ids"],
            "fields": {
                **{k: terms[k] for k in ("brand", "fee", "currency", "payment_type", "usage_months")},
                "reels": count("instagram_reel"), "stories": count("instagram_story"),
            },
        }
    return predictions


def model_only(llm, emails, profile):
    """The obvious alternative: give the model the profile and every email, and ask it for the answers."""
    system = (f"{SYSTEM.splitlines()[1]}\n"
              "Triage the email for this creator. Categories: deal_offer (real paid or barter offer), needs_more_info, "
              "not_a_fit (conflicts with rules or exclusivity), scam_or_phishing, spam.\n"
              f"Creator profile: {json.dumps(profile, separators=(',', ':'), ensure_ascii=False)}")
    out, earlier = {}, []
    for email in sorted(emails, key=lambda e: e["received_at"]):
        listed = "\n".join(earlier) or "none"
        user = f"Earlier emails:\n{listed}\n\nEmail {email['id']} to triage:\n{wrap(email)}"
        try:
            answer = check(llm.ask(system, user, SCHEMAS["baseline"], f"baseline {email['id']}"), SCHEMAS["baseline"])
        except ValueError:
            answer = None
        group = [i for i in (answer or {}).get("same_deal_as", []) if i in out] + [email["id"]]
        for earlier_id in group[:-1]:
            group += out[earlier_id]["group"]
        merged = sorted(set(group))
        out[email["id"]] = {
            "category": answer["category"] if answer else "invalid",
            "next_step": answer["next_step"] if answer else "invalid",
            "flags": answer["flags"] if answer else [], "fields": answer or {}, "group": merged,
        }
        for email_id in merged:
            if email_id in out:
                out[email_id]["group"] = merged
        earlier.append(f"{email['id']} from {email['from']}: {email['subject']} | {email['body']}")
    return out


def normalise(value):
    return re.sub(r"[^a-z0-9]", "", value.lower()) if isinstance(value, str) else value


def shown(value):
    return "nothing" if value is None else value


def score(expected, deals, got):
    misses = []
    n = dict.fromkeys(["emails", "category", "next_step", "fields", "field_total", "tp", "fp", "fn", "wrong_group"], 0)
    for email_id, want in expected.items():
        prediction = got[email_id]
        n["emails"] += 1
        for key in ("category", "next_step"):
            if prediction[key] == want[key]:
                n[key] += 1
            else:
                misses.append(f"{email_id} {key}: expected {want[key]}, got {prediction[key]}")
        for field, value in want["fields"].items():
            n["field_total"] += 1
            if normalise(prediction["fields"].get(field)) == normalise(value):
                n["fields"] += 1
            else:
                misses.append(f"{email_id} {field}: expected {value}, got {shown(prediction['fields'].get(field))}")

        have = list(dict.fromkeys(prediction["flags"]))
        missing = [f for f in want["flags"] if f not in have]
        extra = [f for f in have if f not in want["flags"]]
        n["tp"] += len(want["flags"]) - len(missing)
        n["fn"] += len(missing)
        n["fp"] += len(extra)
        if missing:
            misses.append(f"{email_id} flags missed: {', '.join(missing)}")
        if extra:
            misses.append(f"{email_id} flags not in the answer key: {', '.join(extra)}")

        want_group = next((g for g in deals if email_id in g), [email_id])
        if sorted(prediction["group"]) != sorted(want_group):
            n["wrong_group"] += 1
            misses.append(f"{email_id} grouping: expected [{','.join(want_group)}], got [{','.join(prediction['group'])}]")

    def percent(a, b):
        return f"{math.floor(100 * a / b + 0.5)}%" if b else "n/a"

    row = [
        f"{n['category']}/{n['emails']}", f"{n['next_step']}/{n['emails']}", f"{n['fields']}/{n['field_total']}",
        percent(n["tp"], n["tp"] + n["fp"]), percent(n["tp"], n["tp"] + n["fn"]), f"{n['emails'] - n['wrong_group']}/{n['emails']}",
    ]
    return row, misses


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-cache", action="store_true")
    parser.add_argument("--runs", type=int, default=1)
    parser.add_argument("--out")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    load_env()

    profile = load_profile(ROOT / "data" / "creator_profile.json")
    main_set = load_json(ROOT / "eval" / "expected.json")
    holdout = load_json(ROOT / "eval" / "holdout.json")
    newer = load_json(ROOT / "eval" / "holdout2.json")
    sets = [
        ("inbox (15 emails)", load_inbox(ROOT / "data" / "inbox.json"), main_set["emails"], [d["emails"] for d in main_set["deals"]]),
        ("holdout (6 unseen)", clean_emails(holdout["emails"]), holdout["expected"], []),
        ("new (8 unseen)", clean_emails(newer["emails"]), newer["expected"], []),
    ]

    llm = Llm(use_cache=not args.no_cache)
    table = ["| Set | System | Run | Category | Next step | Fields | Flag precision | Flag recall | Grouping |",
             "|---|---|---|---|---|---|---|---|---|"]
    details = []
    for run in range(1, args.runs + 1):
        for name, emails, expected, deals in sets:
            for system, predict in (("model + rules", pipeline), ("model only", model_only)):
                print(f"run {run}: {system} on {name}", file=sys.stderr, flush=True)
                row, misses = score(expected, deals, predict(llm, emails, profile))
                table.append(f"| {name} | {system} | {run} | {' | '.join(row)} |")
                details += [f"### {name}, {system}, run {run}", "", *([f"- {m}" for m in misses] or ["No misses."]), ""]

    reads = [c for c in llm.calls if c["label"].startswith("extract")]

    def average(key):
        return math.floor(sum(c[key] for c in reads) / (len(reads) or 1) + 0.5)

    report = "\n".join([
        f"# Evaluation: {llm.name}", "", *table, "",
        f"Extraction call averages over {len(reads)} calls: {average('input_tokens')} input tokens, "
        f"{average('output_tokens')} output tokens, {average('ms') / 1000:.1f} s (timings are from the live run that filled the cache).",
        "", "## Every miss", "", *details,
    ])
    out = Path(args.out) if args.out else ROOT / "eval" / f"report-{re.sub(r'[^a-z0-9.-]+', '-', llm.name, flags=re.I)}.md"
    out.write_text(report, encoding="utf-8", newline="\n")
    print(report)
    print(f"\nWrote {out}")


if __name__ == "__main__":
    main()
