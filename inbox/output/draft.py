"""Draft replies. Code picks the points, the model words them, code checks the result."""
import re

from inbox.deals.parse import FLAGS, amounts_in
from inbox.deals.profile import included_usage_months
from inbox.deals.rules import domain_of, inr
from inbox.model.extract import language_of
from inbox.model.schema import SCHEMAS, check

CHECK_FIRST = "Thank them and say you need to check whether this fits your current commitments before going further."
CONFIRM_TO_AGENCY = "Say you will share GST and payment details once the brand has confirmed the agency is acting for them."
CONFIRM_TO_BRAND = ('Include this question, keeping "me" and "your": "Could you confirm that the agency which wrote to me is '
                    'handling this campaign for you?" Then say you will share GST details after that.')

SYSTEM = """You write a short email reply for a content creator to review before sending.
Cover every point you are given and nothing else: no extra numbers, promises, dates or personal details.
Write only the body: no greeting, no sign-off, no names. Under 90 words. Warm and direct. Plain text, no subject line."""

# Ready-made sentences, used when the model's draft is rejected.
LINES = {
    CHECK_FIRST: "Thanks for reaching out. I need to check whether this fits my current commitments before going further.",
    "Say you have an existing category exclusivity, so you cannot take this on. Do not name the other brand.":
        "I have an existing exclusivity in this category, so I cannot take this on.",
    "Say you do not promote this category.": "I do not promote this category.",
    "Say the attachment did not arrive and ask them to resend it.": "The attachment did not come through. Could you resend it?",
    "Say the requested go-live date has already passed and ask for the correct date.":
        "The go-live date in your email has already passed. Could you confirm the correct date?",
    "Ask which deliverables they want.": "Which deliverables do you have in mind?",
    "Ask for their budget.": "What is your budget?",
    "Ask for the timeline.": "What is the timeline?",
    "Ask what usage rights they need.": "What usage rights would you need?",
    "Say the timeline is very tight and ask whether the dates can move.":
        "The timeline is very tight. Is there any flexibility on the dates?",
    CONFIRM_TO_BRAND: "Could you confirm that the agency which wrote to me is handling this campaign for you? "
                      "I will share GST details after that.",
    CONFIRM_TO_AGENCY: "I will share GST and payment details once the brand confirms your agency is handling this campaign.",
    "Ask for the business name, website and advance payment terms.":
        "Could you share your business name, website and advance payment terms?",
    "Thank them and politely decline this campaign.": "Thank you for thinking of me, but I will have to pass on this one.",
    "Thank them and say you are interested in hearing more.": "Thanks for reaching out. I would love to hear more.",
    "Thank them and confirm you are happy to go ahead.": "Thanks for the offer. I am happy to go ahead. Please send the agreement.",
    "Thank them and say you are interested.": "Thanks for reaching out. I am interested.",
}

# Used when the model answers a Hinglish email in English. Points with no line here stay in English.
HINGLISH = {
    "Thank them and say you are interested.": "Message ke liye thank you. Mujhe yeh collab karne mein interest hai.",
    "Thank them and say you are interested in hearing more.": "Message ke liye thank you. Mujhe aur details chahiye.",
    "Ask for the business name, website and advance payment terms.":
        "Kya aap apna business name, website aur advance payment terms share kar sakte hain?",
    "Ask which deliverables they want.": "Aapko kaun se deliverables chahiye?",
    "Ask for their budget.": "Aapka budget kya hai?",
    "Ask for the timeline.": "Timeline kya hai?",
    "Ask what usage rights they need.": "Aapko kaun se usage rights chahiye?",
}


def draft_points(deal, profile):
    """What the reply should say. Built from checked facts only, never from the sender's wording."""
    terms, flags = deal["terms"], deal["flags"]
    codes = {f["code"] for f in flags}
    points = []

    if deal["next_step"] == "decline":
        points.append("Thank them and politely decline this campaign.")
        if "exclusivity_conflict" in codes and profile["current_exclusivity"]:
            points.append("Say you have an existing category exclusivity, so you cannot take this on. Do not name the other brand.")
        if "content_rule" in codes:
            points.append("Say you do not promote this category.")
        return points

    if deal["next_step"] == "ask_for_details":
        points.append("Thank them and say you are interested in hearing more.")
        if "missing_attachment" in codes:
            points.append("Say the attachment did not arrive and ask them to resend it.")
        if "deadline_passed" in codes:
            points.append("Say the requested go-live date has already passed and ask for the correct date.")
        if not terms["deliverables"]:
            points.append("Ask which deliverables they want.")
        if terms["fee"] is None:
            points.append("Ask for their budget.")
        if not terms["deadline"]:
            points.append("Ask for the timeline.")
        points.append("Ask what usage rights they need.")
        return points

    if "possible_conflict" in codes:
        points.append(CHECK_FIRST)
    elif deal["next_step"] == "accept":
        points.append("Thank them and confirm you are happy to go ahead.")
    else:
        points.append("Thank them and say you are interested.")
    if "below_rate" in codes and deal["floor_inr"] is not None:
        if terms["payment_type"] == "gifting":
            points.append(f"Say you do not do this for product alone; your fee for these deliverables is {inr(deal['floor_inr'])}.")
        else:
            points.append(f"Say your fee for these deliverables is {inr(deal['floor_inr'])}.")
    if "usage_rights" in codes:
        points.append(f"Say the quoted fee covers up to {included_usage_months(profile)} months of paid-ad usage; anything longer, "
                      "perpetual or whitelisting is priced separately. Ask what duration they need.")
    if "tight_timeline" in codes:
        points.append("Say the timeline is very tight and ask whether the dates can move.")
    if "unverified_agency" in codes:
        # The wording depends on who receives the reply: the brand itself, or the third party.
        sender = f"({domain_of(deal['contact_email'])})"
        to_agency = any(f["code"] == "unverified_agency" and sender in f["reason"] for f in flags)
        points.append(CONFIRM_TO_AGENCY if to_agency else CONFIRM_TO_BRAND)
    if "free_mail_sender" in codes:
        points.append("Ask for the business name, website and advance payment terms.")
    return points


def frame(deal, body, profile):
    """Greeting and sign-off are written by code."""
    terms = deal["terms"]
    to = terms["contact_name"] or (f"{terms['brand']} team" if terms["brand"] else "there")
    hello = "Hi" if deal["language"] in ("english", "other") else "Namaste"
    return f"{hello} {to},\n\n{body.strip()}\n\nBest,\n{profile['name'].split(' ')[0]}"


def _sentence(point, hinglish):
    if hinglish:
        point = HINGLISH.get(point) or re.sub(
            r"^Say your fee for these deliverables is (.*)\.$", r"In deliverables ke liye meri fee \1 hai.", point)
    if point in LINES:
        return LINES[point]
    point = re.sub(r"^Say you do not do this for product alone; your fee", "I do not take these on for product alone. My fee", point)
    point = re.sub(r"^Say your fee", "My fee", point)
    point = re.sub(r"^Say the quoted fee covers", "My fee covers", point)
    return point.replace("is priced separately. Ask what duration they need.", "is priced separately. What duration do you need?")


def template(deal, points, profile):
    hinglish = deal["language"] in ("hinglish", "hindi")
    return frame(deal, " ".join(_sentence(p, hinglish) for p in points), profile)


def draft_problem(text, points, deal):
    """Rejects a draft that adds numbers, personal details or links that code did not approve."""
    terms = deal["terms"]
    allowed = set(amounts_in(f"{' '.join(points)} {terms['product'] or ''} {terms['brand'] or ''}"))
    numbers = amounts_in(text)
    extra = next((n for n in numbers if n not in allowed), None)
    if extra is not None:
        return f"unapproved number {extra}"
    if re.search(r"https?:|www\.|@", text):
        return "contains a link or address"
    if re.search(r"\b(address|phone|whatsapp|account number|otp|password|gstin)\b", text, FLAGS):
        return "mentions personal details"
    floor = deal["floor_inr"]
    if floor is not None and any(inr(floor) in p for p in points) and floor not in numbers:
        return "dropped the fee"
    if not 40 <= len(text) <= 900:
        return "wrong length"
    return None


def write_draft(llm, deal, profile):
    if deal["next_step"] in ("ignore", "report"):
        return None
    points = draft_points(deal, profile)
    english = deal["language"] in ("english", "other")
    language = "English" if english else "Hinglish (Hindi written in the Latin alphabet, mixed with English)"
    listed = "\n".join(f"- {p}" for p in points)
    try:
        answer = llm.ask(SYSTEM, f"Write in {language}.\nPoints:\n{listed}", SCHEMAS["reply"], f"draft {deal['id']}")
        reply = check(answer, SCHEMAS["reply"])["reply"]
        greeted = re.match(r"\s*(hi|hello|hey|dear|namaste)\b", reply, FLAGS)
        wrong_language = not english and language_of(reply) == "english"
        if not greeted and not wrong_language and not draft_problem(reply, points, deal):
            return {"text": frame(deal, reply, profile), "source": "model"}
    except ValueError:  # bad JSON or wrong shape
        pass
    return {"text": template(deal, points, profile), "source": "template"}
