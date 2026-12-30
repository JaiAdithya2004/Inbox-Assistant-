"""Puts emails about the same deal together. The latest stated terms win."""
import re

from inbox.deals.decide import categorise, is_scam, is_spam, money, next_step
from inbox.deals.profile import usd_rate
from inbox.deals.rules import domain_of, flag, inr, sender_kind, term_flags, to_inr


def _slug(text):
    return re.sub(r"[^a-z0-9]", "", text.lower())


def _from_brand_domain(read, brand):
    """"acmefoods.com" matches the brand "Acme Foods": the brand is writing from its own domain."""
    sender = read["email"]["from"]
    if not brand or sender_kind(sender) == "free_mail":
        return False
    return _slug(domain_of(sender).split(".")[0]) == _slug(brand)


def _same_deal(group, read):
    sender = read["email"]["from"]
    for other in group:
        a, b = other["terms"]["product_category"], read["terms"]["product_category"]
        if a != b and not {a, b} & {"unknown", "other"}:
            continue
        if other["email"]["from"].lower() == sender.lower():
            return True
        if other["terms"]["brand"] and read["terms"]["brand"]:
            if _slug(other["terms"]["brand"]) == _slug(read["terms"]["brand"]):
                return True
        elif sender_kind(sender) == "company" and domain_of(other["email"]["from"]) == domain_of(sender):
            return True
    return False


def _merge(emails, rate):
    """Returns (terms, history, conflicts).

    A fee the brand stated that is then changed by someone else (agency, other domain)
    is still updated, but flagged so it gets confirmed before accepting.
    """
    def rupees(terms):
        return to_inr(terms["fee"], terms["currency"], rate)

    brand = next((r["terms"]["brand"] for r in emails if r["terms"]["brand"]), None)
    terms = emails[0]["terms"]
    brand_terms = terms if _from_brand_domain(emails[0], brand) else None
    history, conflicts = [], []
    if terms["fee"] is not None:
        history.append(f"{emails[0]['email']['id']}: fee {inr(rupees(terms))}")

    for read in emails[1:]:
        new, email = read["terms"], read["email"]
        direct = _from_brand_domain(read, brand)
        if new["fee"] is not None:
            if terms["fee"] is not None and rupees(new) != rupees(terms):
                history.append(f"{email['id']}: fee changed to {inr(rupees(new))}")
            if direct:  # the brand writing again settles any earlier disagreement
                brand_terms, conflicts = new, []
            elif brand_terms and brand_terms["fee"] is not None and rupees(new) != rupees(brand_terms):
                conflicts = [flag("conflicting_terms",
                                  f"{email['id']} ({email['from']}) states {inr(rupees(new))}, but the brand itself said "
                                  f"{inr(rupees(brand_terms))}. Confirm with the brand.")]

        merged = {key: (old if new[key] in (None, "unknown", "none_stated", []) else new[key]) for key, old in terms.items()}
        merged["brand"] = terms["brand"] if terms["brand"] is not None else new["brand"]
        first, second = (new, terms) if direct else (terms, new)
        merged["contact_name"] = first["contact_name"] if first["contact_name"] is not None else second["contact_name"]
        merged["usage_perpetual"] = terms["usage_perpetual"] or new["usage_perpetual"]
        merged["usage_whitelisting"] = terms["usage_whitelisting"] or new["usage_whitelisting"]
        terms = merged
    return terms, history, conflicts


def build_deals(reads, profile):
    groups = []
    for read in sorted(reads, key=lambda r: r["email"]["received_at"]):
        # Scams and spam stay alone, so they can never change the terms of a real deal.
        group = None
        if not (is_scam(read["flags"]) or is_spam(read)):
            group = next((g for g in groups
                          if not is_scam(g[0]["flags"]) and not is_spam(g[0]) and _same_deal(g, read)), None)
        if group:
            group.append(read)
        else:
            groups.append([read])

    deals = []
    for emails in groups:
        terms, history, conflicts = _merge(emails, usd_rate(profile))
        # Rate and date checks on a scam's made-up terms would only add noise.
        no_offer = any(is_scam(r["flags"]) for r in emails) or (len(emails) == 1 and is_spam(emails[0]))
        of_terms = [] if no_offer else term_flags(terms, profile)
        flags = []
        for f in [f for r in emails for f in r["flags"]] + conflicts + of_terms:
            if f not in flags:
                flags.append(f)
        category = categorise(len(emails) == 1 and is_spam(emails[0]), terms, flags)
        direct = next((r for r in reversed(emails) if _from_brand_domain(r, terms["brand"])), emails[-1])
        deals.append({
            "id": emails[0]["email"]["id"],
            "email_ids": [r["email"]["id"] for r in emails],
            "contact_email": direct["email"]["from"],
            "language": (direct["extraction"] or {}).get("language", "english"),
            "terms": terms,
            "history": history,
            "flags": flags,
            "category": category,
            "next_step": next_step(category, terms, flags),
            **money(terms, profile),
            "draft": None,
        })
    return deals
