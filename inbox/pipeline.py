"""Load the files, read each email, group them into deals, draft replies."""
import json
from pathlib import Path

from inbox.deals.group import build_deals
from inbox.deals.profile import clean_profile
from inbox.model.extract import read_email
from inbox.output.draft import write_draft

EMAIL_KEYS = ["id", "received_at", "from", "subject", "body"]


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def clean_emails(raw):
    for email in raw:
        bad = [k for k in EMAIL_KEYS if not isinstance(email.get(k), str)]
        if bad:
            raise ValueError(f"Email {email.get('id', '?')} is missing: {', '.join(bad)}")
    return [{k: email[k] for k in EMAIL_KEYS} for email in raw]


def load_inbox(path):
    return clean_emails(load_json(path))


def load_profile(path):
    return clean_profile(load_json(path))


def process_inbox(llm, emails, profile, drafts=True, log=lambda message: None):
    reads = []
    # One email per call and one at a time: emails cannot influence each other.
    for email in emails:
        log(f"reading {email['id']}")
        reads.append(read_email(llm, email, profile))
    deals = build_deals(reads, profile)
    if drafts:
        for deal in deals:
            log(f"drafting {deal['id']}")
            deal["draft"] = write_draft(llm, deal, profile)
    return reads, deals
