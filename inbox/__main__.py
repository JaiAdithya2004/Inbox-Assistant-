"""Command line:  python -m inbox [--inbox file] [--profile file] [--out folder] [--no-cache]"""
import argparse
import json
import sys
from pathlib import Path

from inbox.deals.profile import profile_warnings
from inbox.model.llm import Llm, load_env
from inbox.output.summary import summarise
from inbox.pipeline import load_inbox, load_profile, process_inbox


def main():
    parser = argparse.ArgumentParser(prog="python -m inbox", description="Triage a creator's brand inbox.")
    parser.add_argument("--inbox", default="data/inbox.json")
    parser.add_argument("--profile", default="data/creator_profile.json")
    parser.add_argument("--out", default="out")
    parser.add_argument("--no-cache", action="store_true", help="ignore saved answers and call the model")
    args = parser.parse_args()

    sys.stdout.reconfigure(encoding="utf-8")
    load_env()
    llm = Llm(use_cache=not args.no_cache)
    profile = load_profile(args.profile)
    emails = load_inbox(args.inbox)
    for warning in profile_warnings(profile):
        print(f"Warning: {warning}", file=sys.stderr)
    print(f"Model: {llm.name} (saved answers are reused)", file=sys.stderr)
    _, deals = process_inbox(llm, emails, profile, log=lambda m: print(f"  {m}", file=sys.stderr, flush=True))

    summary = summarise(deals, profile)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "summary.md").write_text(summary, encoding="utf-8", newline="\n")
    results = {"today": profile["today"], "emails": emails, "deals": deals}
    (out / "results.json").write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8", newline="\n")

    print(summary)
    fresh = sum(not c["cached"] for c in llm.calls)
    print(f"{len(llm.calls)} model calls ({fresh} live, {len(llm.calls) - fresh} cached). "
          f"Wrote {args.out}/summary.md and {args.out}/results.json")


if __name__ == "__main__":
    main()
