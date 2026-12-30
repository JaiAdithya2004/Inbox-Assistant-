"""Category and next step. The model never sets either."""
import re

from inbox.deals.profile import usd_rate
from inbox.deals.rules import SALES_PITCH, rate_floor, to_inr

SCAM = {"prompt_injection", "pay_to_join", "credential_phishing"}
NEEDS_NEGOTIATION = {
    "possible_conflict", "below_rate", "usage_rights", "tight_timeline",
    "conflicting_terms", "unverified_agency", "free_mail_sender", "suspicious_domain",
}


def is_scam(flags):
    return any(f["code"] in SCAM for f in flags)


def is_spam(read):
    text = f"{read['email']['subject']} {read['email']['body']}"
    kind = (read["extraction"] or {}).get("email_kind")
    if SALES_PITCH.search(text):
        return True  # something being sold to the creator, whatever the model made of the numbers
    advert = kind == "bulk_newsletter_or_advert" or re.search(r"\bunsubscribe\b", text, re.I | re.A)
    return bool(advert) and not read["terms"]["deliverables"]


def categorise(spam, terms, flags):
    """Order matters: safety first, then the creator's own limits, then completeness."""
    codes = {f["code"] for f in flags}
    if is_scam(flags):
        return "scam_or_phishing"
    if spam:
        return "spam"
    if codes & {"content_rule", "exclusivity_conflict"}:
        return "not_a_fit"
    has_pay = terms["fee"] is not None or terms["payment_type"] == "gifting"
    if not has_pay or not terms["deliverables"] or codes & {"deadline_passed", "missing_attachment", "needs_manual_review"}:
        return "needs_more_info"
    return "deal_offer"


def next_step(category, terms, flags):
    fixed = {"scam_or_phishing": "report", "spam": "ignore", "not_a_fit": "decline", "needs_more_info": "ask_for_details"}
    if category in fixed:
        return fixed[category]
    blocked = terms["payment_type"] != "cash" or any(f["code"] in NEEDS_NEGOTIATION for f in flags)
    return "negotiate" if blocked else "accept"


def money(terms, profile):
    fee = terms["fee"]
    return {
        "floor_inr": rate_floor(terms, profile)[0],
        "offer_inr": None if fee is None else to_inr(fee, terms["currency"], usd_rate(profile)),
    }
