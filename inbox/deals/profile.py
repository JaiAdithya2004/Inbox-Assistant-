"""Everything that differs between creators is read from their profile here."""
import re

from inbox.model.schema import SCHEMAS

DEFAULT_USD_RATE = 84
DEFAULT_USAGE_MONTHS = 3
PROFILE_KEYS = ["name", "email", "base_rates_inr", "currency_note", "current_exclusivity", "content_rules", "usage_rights_policy", "today"]

# Topics that code can recognise by itself, without asking the model.
TOPICS = [
    {
        "category": "gambling_betting_fantasy_sports",
        "rule": re.compile(r"gambl|betting|fantasy|casino|rummy|poker", re.I),
        "email": re.compile(r"\b(fantasy (sports?|cricket|football|league)|betting|casino|gambling|rummy|poker)\b", re.I),
        "label": "Gambling, betting or fantasy sports",
    },
    {
        "category": "crypto_trading",
        "rule": re.compile(r"crypto|trading|forex", re.I),
        "email": re.compile(r"\b(crypto\w*|bitcoin|trading (tips?|signals?|calls?)|forex)\b", re.I),
        "label": "Crypto or trading tips",
    },
]

# What is left of a rule after removing these words is something the built-in topics do not cover.
COVERED = re.compile(
    r"\b(no|never|any|and|or|apps?|platforms?|promotions?|promote|content|gambling|betting|fantasy|sports?|casino|"
    r"rummy|poker|crypto\w*|bitcoin|trading|tips?|signals?|forex)\b", re.I)
# Paying to join is always treated as a scam, whatever the profile says.
PAY_RULE = re.compile(r"\bpay(s|ing)? to (join|participate|apply)|joining fee", re.I)

KNOWN_CATEGORIES = [c for c in SCHEMAS["extraction"]["properties"]["product_category"]["enum"] if c not in ("other", "unknown")]


def clean_profile(raw):
    """Keeps only the fields the tool uses, and fails early if one is missing."""
    missing = [k for k in PROFILE_KEYS if k != "currency_note" and k not in raw]
    if missing:
        raise ValueError(f"The profile is missing: {', '.join(missing)}")
    return {k: raw[k] for k in PROFILE_KEYS if k in raw}


def _stated_usd_rate(profile):
    match = re.search(r"1\s*USD\s*=\s*(?:INR\s*)?(\d+(?:\.\d+)?)", profile.get("currency_note") or "", re.I)
    return float(match[1]) if match else None


def _stated_usage_months(profile):
    match = re.search(r"(\d+)\s*months?", profile["usage_rights_policy"], re.I)
    return int(match[1]) if match else None


def usd_rate(profile):
    rate = _stated_usd_rate(profile) or DEFAULT_USD_RATE
    return int(rate) if float(rate).is_integer() else rate


def included_usage_months(profile):
    months = _stated_usage_months(profile)
    return DEFAULT_USAGE_MONTHS if months is None else months


def profile_warnings(profile):
    """Says when a number had to be assumed, so it is never used silently."""
    out = []
    if _stated_usd_rate(profile) is None:
        out.append(f"No exchange rate found in the profile's currency_note, so 1 USD = {DEFAULT_USD_RATE} INR is assumed. "
                   'Write it as "1 USD = 84 INR".')
    if _stated_usage_months(profile) is None:
        out.append(f"No number of months found in the profile's usage_rights_policy, so {DEFAULT_USAGE_MONTHS} months of usage "
                   'is assumed to be included. Write it as "3 months".')
    return out


def topics_for(profile):
    return [t for t in TOPICS if any(t["rule"].search(rule) for rule in profile["content_rules"])]


def category_key(text):
    return re.sub(r"[^a-z]+", "_", text.strip().lower())


def restrictions_for_model(profile):
    """Rules and exclusivities that code cannot check, so the model is asked about them."""
    rules = [
        {"ask": rule, "rule": rule}
        for rule in profile["content_rules"]
        if not PAY_RULE.search(rule) and re.sub(r"[^a-z]", "", COVERED.sub("", rule), flags=re.I)
    ]
    exclusivities = [
        {"ask": f'Products or services in the category "{e["category"]}"', "exclusivity": e}
        for e in profile["current_exclusivity"]
        if profile["today"] <= e["until"] and category_key(e["category"]) not in KNOWN_CATEGORIES
    ]
    return rules + exclusivities
