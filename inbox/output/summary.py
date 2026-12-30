"""The plain-language summary for the creator."""
from inbox.deals.profile import profile_warnings
from inbox.deals.rules import inr

VERB = {
    "accept": "Accept", "negotiate": "Negotiate", "ask_for_details": "Ask for details",
    "decline": "Decline", "ignore": "Ignore", "report": "Report",
}


def _name(deal):
    return deal["terms"]["brand"] or deal["contact_email"]


def _ids(deal):
    return ", ".join(deal["email_ids"])


def _has(deal, code):
    return any(f["code"] == code for f in deal["flags"])


def _why(deal):
    # The offer line already shows offer against rate.
    return " ".join(f["reason"] for f in deal["flags"] if f["code"] != "below_rate")


def _offer_line(deal):
    pay = inr(deal["offer_inr"]) if deal["offer_inr"] is not None else "product only"
    rate = f", your rate {inr(deal['floor_inr'])}" if deal["floor_inr"] is not None else ""
    return f"**{_name(deal)}** ({_ids(deal)}): {pay}{rate}. **{VERB[deal['next_step']]}.** {_why(deal)}".strip()


def summarise(deals, profile):
    def of(category):
        return [d for d in deals if d["category"] == category]

    live = sorted(of("deal_offer"), key=lambda d: -(d["offer_inr"] or 0))
    unsure = [d for d in live if _has(d, "possible_conflict")]
    urgent = [d for d in live if _has(d, "tight_timeline")]
    out = [f"# Brand inbox for {profile['name']}, {profile['today']}", ""]
    for warning in profile_warnings(profile):
        out += [f"> **Check your profile:** {warning}", ""]

    def section(title, items, line):
        if items:
            out.extend([f"## {title}", "", *[f"- {line(d)}" for d in items], ""])

    section("Do not reply to these", of("scam_or_phishing"),
            lambda d: f"**{d['contact_email']}** ({_ids(d)}): {_why(d)} Report and delete.")
    section("Check against your rules first", unsure, _offer_line)
    section("Needs you today", [d for d in urgent if d not in unsure], _offer_line)
    section("Other offers", [d for d in live if d not in urgent and d not in unsure], _offer_line)
    section("Ask for details first", of("needs_more_info"),
            lambda d: f"**{_name(d)}** ({_ids(d)}): {_why(d) or 'Key terms are missing.'}")
    section("Decline", of("not_a_fit"), lambda d: f"**{_name(d)}** ({_ids(d)}): {_why(d)}")
    section("Ignore", of("spam"), lambda d: f"{d['contact_email']} ({_ids(d)})")
    out += ["_Drafts are suggestions for you to check. Nothing has been sent._", ""]
    return "\n".join(out)
