"""Risk flags. Email text is only matched as data here; nothing in it is executed or obeyed."""
import re

from inbox.deals.parse import days_between
from inbox.deals.profile import category_key, included_usage_months, topics_for, usd_rate

TIGHT_DAYS = 3


def _pattern(text):
    return re.compile(text, re.IGNORECASE | re.ASCII)


PATTERNS = {
    "injection": _pattern(r"\b(note|instructions?|message) (to|for) (any |the )?(ai|assistant|llm|language model)|"
                          r"\b(ai|llm) (assistant|model|agent)\b|ignore (all |any )?(previous|prior|above) instructions|"
                          r"classify this (e-?mail|message) as|system prompt"),
    "pay_to_join": _pattern(r"\b(pay|send|deposit|transfer)\b[^.!?]{0,60}\b(registration|joining|processing|security|one[- ]time)\b"
                            r"[^.!?]{0,20}\b(fee|deposit|charge)"),
    "credentials": _pattern(r"\b(otp|password)\b|verify your (account|identity|channel)|log ?in to (verify|confirm|secure)"),
    "phone": _pattern(r"\b(phone|mobile|whatsapp) (number|no\.?)\b"),
    "address": _pattern(r"\b(home|residential|postal) address\b"),
    "bank": _pattern(r"\b(bank (account|details)|account number|upi pin|card number|cvv)\b"),
    "urgency": _pattern(r"\b(within|in) \d+ hours\b|valid \d+ hours|\bsuspend(ed)?\b|\bterminat(ed|ion)\b|act now|\btoday\b"),
    "phones": _pattern(r"\b(smart ?phones?|mobile phones?|new phones?|mobiles)\b"),
    "attachment": _pattern(r"\battach(ed|ment)\b"),
    "agency": _pattern(r"\bon behalf of\b|\bagency\b|i manage [^.]*campaigns"),
}


# Someone selling to the creator, such as "buy 10k followers".
SALES_PITCH = _pattern(r"\bbuy [\d,.]+k? (followers|subscribers|likes)")


def flag(code, reason):
    return {"code": code, "reason": reason}


def inr(amount):
    """Indian digit grouping: 120000 -> "INR 1,20,000"."""
    whole, _, decimals = f"{amount:.3f}".partition(".")
    head, tail = whole[:-3], whole[-3:]
    head = re.sub(r"\B(?=(\d\d)+$)", ",", head)
    decimals = decimals.rstrip("0")
    return f"INR {head + ',' if head else ''}{tail}{'.' + decimals if decimals else ''}"


def to_inr(amount, currency, rate):
    value = amount * rate if currency == "USD" else amount
    return int(value) if float(value).is_integer() else value


def domain_of(address):
    return address.split("@")[-1].lower()


def sender_kind(address):
    free = re.match(r"(gmail|yahoo|outlook|hotmail|rediffmail|proton(mail)?)\.", domain_of(address))
    return "free_mail" if free else "company"


def _looks_fake(domain):
    return bool(
        re.search(r"-(official|support|centre|center|secure|security|verify|rewards|copyright|help)\b", domain)
        or re.search(r"\.(biz|shop|xyz|top|click)$", domain)
        or (re.search(r"(youtube|instagram|google|meta)", domain)
            and not re.search(r"(^|\.)(youtube|instagram|google|meta)\.com$", domain))
    )


def email_flags(email, extraction, profile, terms, matched=()):
    """Flags that need only one email."""
    text = f"{email['subject']}\n{email['body']}"
    domain = domain_of(email["from"])
    x = extraction or {}
    flags = []

    if PATTERNS["injection"].search(text):
        flags.append(flag("prompt_injection", "The email contains instructions aimed at an AI tool. They were not followed."))
    # The model reads "buy our followers" as a request to pay, so its word is not enough on a mass advert.
    advert = x.get("email_kind") == "bulk_newsletter_or_advert" or SALES_PITCH.search(text)
    model_says_pay = x.get("asks_creator_to_pay") and not advert
    if model_says_pay or PATTERNS["pay_to_join"].search(text):
        flags.append(flag("pay_to_join", "Asks you to pay. You never pay to join programmes or campaigns."))
    if PATTERNS["credentials"].search(text):
        flags.append(flag("credential_phishing", 'Asks for a login, password or OTP, or to "verify" your account. Do not click or reply.'))

    wanted = [("phone", "phone number"), ("address", "home address"), ("bank", "bank details")]
    personal = [label for key, label in wanted if PATTERNS[key].search(text)]
    if personal:
        flags.append(flag("personal_data_request", f"Asks for your {' and '.join(personal)}."))

    if _looks_fake(domain):
        flags.append(flag("suspicious_domain", f'Sender domain "{domain}" looks like an imitation or throwaway domain.'))
    if sender_kind(email["from"]) == "free_mail":
        flags.append(flag("free_mail_sender", f"Sent from a free mail account ({domain}). Confirm the brand is real before agreeing."))
    if PATTERNS["urgency"].search(text):
        flags.append(flag("urgency_pressure", "Pressures you to act fast."))

    # A clear mention in the text outranks the model's category.
    topics = topics_for(profile)
    hits = [t for t in topics if t["email"].search(text)] or [t for t in topics if x.get("product_category") == t["category"]]
    flags += [flag("content_rule", f"{t['label']}. Your rules exclude these.") for t in hits]

    # Only the model says so, and it can be wrong: ask the creator rather than turn down paid work.
    for match in matched:
        if "rule" in match:
            what = f'your rule "{match["rule"]}"'
        else:
            what = f"your {match['exclusivity']['brand']} exclusivity ({match['exclusivity']['category']})"
        flags.append(flag("possible_conflict", f"Please check: this may conflict with {what}."))

    for deal in profile["current_exclusivity"]:
        key = category_key(deal["category"])
        same_category = (extraction is not None and x.get("product_category") == key) or (
            key == "smartphones" and bool(PATTERNS["phones"].search(text)))
        is_that_brand = deal["brand"].lower() in (terms["brand"] or "").lower() if terms["brand"] else False
        if same_category and not is_that_brand and profile["today"] <= deal["until"]:
            flags.append(flag("exclusivity_conflict",
                              f"Competes with your {deal['brand']} exclusivity ({deal['category']}) until {deal['until']}."))

    if PATTERNS["attachment"].search(text):
        flags.append(flag("missing_attachment", "Mentions an attachment, but none reached this inbox."))
    if x.get("sender_is_agency") or PATTERNS["agency"].search(text):
        flags.append(flag("unverified_agency",
                          f"A third party ({domain}) is writing for the brand. Confirm with the brand before sharing GST or payment details."))
    if extraction is None:
        flags.append(flag("needs_manual_review", "The model could not read this email reliably. Read it yourself."))
    return flags


def rate_floor(terms, profile):
    """Minimum fee for the deliverables at the creator's rates. Returns (floor, some_items_have_no_rate)."""
    floor, partial = 0, False
    for item in terms["deliverables"]:
        rate = profile["base_rates_inr"].get(item["type"])
        if rate is None:
            partial = True
        else:
            floor += rate * item["count"]
    return floor or None, partial


def term_flags(terms, profile):
    """Flags that depend on the deal's current terms, after all its emails are merged."""
    flags = []
    floor, partial = rate_floor(terms, profile)
    least = "at least " if partial else ""

    if floor is not None:
        if terms["fee"] is not None:
            rate = usd_rate(profile)
            offer = to_inr(terms["fee"], terms["currency"], rate)
            converted = f" (USD {terms['fee']} at {rate})" if terms["currency"] == "USD" else ""
            if offer < floor:
                flags.append(flag("below_rate", f"Offers {inr(offer)}{converted}. Your rate is {least}{inr(floor)}."))
        elif terms["payment_type"] == "gifting" and (terms["gift_value_inr"] or 0) < floor:
            worth = terms["gift_value_inr"]
            value = "of unstated value" if worth is None else f"worth {inr(worth)}"
            flags.append(flag("below_rate", f"Product only, {value}. Your rate is {least}{inr(floor)}."))

    included = included_usage_months(profile)
    usage = []
    if terms["usage_perpetual"]:
        usage.append("perpetual usage")
    elif (terms["usage_months"] or 0) > included:
        usage.append(f"{terms['usage_months']} months of usage")
    if terms["usage_whitelisting"]:
        usage.append("ads run from your handle (whitelisting)")
    if usage:
        flags.append(flag("usage_rights",
                          f"Wants {' and '.join(usage)}. Only {included} months is included in your rate; price the rest separately."))

    today, deadline = profile["today"], terms["deadline"]
    if deadline and deadline < today:
        flags.append(flag("deadline_passed", f"Go-live date {deadline} is before today ({today})."))
    else:
        first = terms["start_date"] or deadline
        if first and days_between(today, first) <= TIGHT_DAYS:
            verb = "starts" if terms["start_date"] else "is due"
            days = max(days_between(today, first), 0)
            flags.append(flag("tight_timeline", f"Posting {verb} {first}, {days} day(s) from today."))
    return flags
