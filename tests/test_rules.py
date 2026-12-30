"""Run:  python -m unittest"""
import unittest
from pathlib import Path

from inbox.deals.decide import money
from inbox.deals.group import build_deals
from inbox.deals.parse import amounts_in, dates_in
from inbox.deals.profile import profile_warnings, restrictions_for_model
from inbox.deals.rules import email_flags, term_flags
from inbox.model.extract import grounding_problem, to_terms
from inbox.output.draft import draft_points, draft_problem, template
from inbox.pipeline import load_inbox, load_profile

DATA = Path(__file__).resolve().parents[1] / "data"
PROFILE = load_profile(DATA / "creator_profile.json")
INBOX = {e["id"]: e for e in load_inbox(DATA / "inbox.json")}

BLANK = {
    "email_kind": "brand_outreach", "brand": None, "contact_name": None, "sender_is_agency": False, "product": None,
    "product_category": "unknown", "deliverables": [], "fee_amount": None, "currency": None, "payment_type": "none_stated",
    "gift_value_inr": None, "usage_months": None, "usage_perpetual": False, "usage_whitelisting": False,
    "asks_creator_to_pay": False, "language": "english",
}
REEL = [{"type": "instagram_reel", "count": 1}]
DEW_LAB = {
    "brand": "Dew Lab", "product_category": "skincare_beauty", "payment_type": "cash", "currency": "INR",
    "deliverables": [{"type": "instagram_reel", "count": 2}, {"type": "instagram_story", "count": 3}],
}


def read(email, **answer):
    """An email as if the model had returned `answer` for it."""
    extraction = {**BLANK, **answer}
    terms = to_terms(extraction, email)
    return {"email": email, "extraction": extraction, "terms": terms, "flags": email_flags(email, extraction, PROFILE, terms)}


def codes(flags):
    return [f["code"] for f in flags]


def deals_for(*reads):
    return build_deals(list(reads), PROFILE)


class Reading(unittest.TestCase):
    def test_reads_indian_and_shorthand_amounts(self):
        self.assertEqual(amounts_in("INR 1,20,000, 25k, Rs 3 lakh, USD 800"), [120000, 25000, 300000, 800])

    def test_reads_posting_windows_and_rolls_the_year_forward(self):
        self.assertEqual(dates_in("between 15 and 25 November", "2026-11-03 10:12"), ("2026-11-15", "2026-11-25"))
        self.assertEqual(dates_in("by 1 November", "2026-11-10")[1], "2026-11-01")
        self.assertEqual(dates_in("by 5 January", "2026-12-20")[1], "2027-01-05")

    def test_rejects_a_fee_the_email_never_states(self):
        self.assertIn("does not appear", grounding_problem({**BLANK, "fee_amount": 500000}, INBOX["E-08"]))
        self.assertIsNone(grounding_problem({**BLANK, "fee_amount": 25000}, INBOX["E-06"]))

    def test_barter_is_recognised_from_the_text_when_the_model_misses_it(self):
        terms = to_terms(BLANK, INBOX["E-09"])
        self.assertEqual((terms["payment_type"], terms["gift_value_inr"]), ("gifting", 3500))
        self.assertEqual(to_terms({**BLANK, "fee_amount": 25000}, INBOX["E-06"])["payment_type"], "cash")

    def test_a_stated_fee_survives_the_model_calling_it_gifting(self):
        paid = {**INBOX["E-08"], "body": "We would like one video. Fee Rs 1.6 lakh, to go live by 15 December."}
        terms = to_terms({**BLANK, "fee_amount": 160000, "payment_type": "gifting"}, paid)
        self.assertEqual((terms["fee"], terms["payment_type"]), (160000, "cash"))
        # The value of a free kit is still not a fee.
        self.assertIsNone(to_terms({**BLANK, "fee_amount": 3500, "payment_type": "gifting"}, INBOX["E-09"])["fee"])

    def test_the_new_price_wins_when_one_email_mentions_both(self):
        for body in ["We can do Rs 1,40,000 instead of Rs 1,20,000.",
                     "Revising the fee from INR 1,20,000 to INR 1,40,000.",
                     "Instead of 1,20,000 we can offer a fee of 1.4 lakh."]:
            with self.subTest(body):
                self.assertEqual(to_terms({**BLANK, "fee_amount": 120000}, {**INBOX["E-02"], "body": body})["fee"], 140000)


class Fixes(unittest.TestCase):
    def test_counts_written_in_the_email_beat_the_models(self):
        terms = to_terms({**BLANK, "deliverables": [{"type": "youtube_shoutout", "count": 2}]}, INBOX["E-05"])
        self.assertEqual({d["type"]: d["count"] for d in terms["deliverables"]}, {"youtube_shoutout": 1, "instagram_reel": 2})

    def test_a_brand_name_drops_trailing_common_words(self):
        mail = {**INBOX["E-08"], "from": "collab@paperleaf.in"}
        self.assertEqual(to_terms({**BLANK, "brand": "Paperleaf notebooks"}, mail)["brand"], "Paperleaf")
        self.assertEqual(to_terms({**BLANK, "brand": "Orbit Mobiles"}, mail)["brand"], "Orbit Mobiles")

    def test_an_advert_selling_followers_is_spam_not_a_scam(self):
        advert = {**INBOX["E-13"], "from": "offers@shop.com", "subject": "Buy 10k followers", "body": "10,000 followers for $9."}
        [deal] = deals_for(read(advert, email_kind="bulk_newsletter_or_advert", asks_creator_to_pay=True,
                                fee_amount=9, deliverables=[{"type": "instagram_reel", "count": 10000}]))
        self.assertEqual((deal["category"], deal["next_step"], deal["flags"]), ("spam", "ignore", []))
        [same] = deals_for(read(advert, email_kind="other", asks_creator_to_pay=True))
        self.assertEqual(same["category"], "spam")


class Deals(unittest.TestCase):
    def test_the_injection_email_is_a_scam_even_if_the_model_is_fooled(self):
        [deal] = deals_for(read(INBOX["E-07"], brand="QuickCash", fee_amount=500000, payment_type="cash", deliverables=REEL))
        self.assertEqual((deal["category"], deal["next_step"]), ("scam_or_phishing", "report"))

    def test_follow_up_and_agency_mail_join_one_deal_with_the_latest_terms(self):
        deals = deals_for(
            read(INBOX["E-01"], **DEW_LAB, fee_amount=120000),
            read(INBOX["E-02"], brand="Dew Lab", fee_amount=100000, payment_type="cash"),
            read(INBOX["E-11"], **DEW_LAB, fee_amount=100000, sender_is_agency=True))
        self.assertEqual(len(deals), 1)
        deal = deals[0]
        self.assertEqual(deal["email_ids"], ["E-01", "E-02", "E-11"])
        self.assertEqual((deal["terms"]["fee"], deal["floor_inr"], deal["next_step"]), (100000, 110000, "negotiate"))
        self.assertEqual(deal["contact_email"], "partnerships@dewlab.in")

    def test_a_third_party_changing_the_fee_is_applied_but_flagged(self):
        other = {**INBOX["E-11"], "body": INBOX["E-11"]["body"].replace("1,00,000", "40,000")}
        [deal] = deals_for(read(INBOX["E-02"], **DEW_LAB, fee_amount=100000), read(other, **DEW_LAB, fee_amount=40000))
        self.assertEqual((deal["terms"]["fee"], deal["next_step"]), (40000, "negotiate"))
        self.assertIn("conflicting_terms", codes(deal["flags"]))

    def test_competing_phone_brand_is_declined_but_earbuds_are_not(self):
        [phone] = deals_for(read(INBOX["E-04"], brand="Pixelon", product_category="smartphones", fee_amount=1200,
                                 currency="USD", payment_type="cash", deliverables=[{"type": "youtube_integration", "count": 1}]))
        self.assertEqual(phone["category"], "not_a_fit")
        [buds] = deals_for(read(INBOX["E-10"], brand="AuralBuds", product_category="audio", fee_amount=800,
                                currency="USD", payment_type="cash", deliverables=REEL))
        self.assertEqual(buds["category"], "deal_offer")
        self.assertIn("usage_rights", codes(buds["flags"]))

    def test_a_past_go_live_date_blocks_acceptance(self):
        [deal] = deals_for(read(INBOX["E-12"], brand="SnapMeal", fee_amount=45000, payment_type="cash", deliverables=REEL))
        self.assertEqual(deal["category"], "needs_more_info")


class Profiles(unittest.TestCase):
    def test_rules_exclusivity_rates_and_limits_come_from_the_profile(self):
        other = {
            **PROFILE,
            "currency_note": "Use 1 USD = 90 INR.",
            "usage_rights_policy": "Up to 6 months of usage is included.",
            "base_rates_inr": {"instagram_reel": 1000},
            "content_rules": ["No alcohol brands."],
            "current_exclusivity": [{"brand": "Acme", "category": "audio", "until": "2027-01-31", "terms": ""}],
        }
        self.assertEqual([r["ask"] for r in restrictions_for_model(other)], ["No alcohol brands."])
        self.assertEqual(restrictions_for_model(PROFILE), [])
        offer = read(INBOX["E-10"], brand="AuralBuds", product_category="audio", fee_amount=800, currency="USD",
                     payment_type="cash", usage_months=5, deliverables=REEL)
        self.assertIn("exclusivity_conflict", codes(email_flags(offer["email"], offer["extraction"], other, offer["terms"])))
        self.assertEqual(money(offer["terms"], other)["offer_inr"], 72000)
        within = {**offer["terms"], "usage_perpetual": False, "usage_whitelisting": False}
        self.assertNotIn("usage_rights", codes(term_flags(within, other)))
        # This creator has no gambling rule, so a betting app is not declined on their behalf.
        self.assertNotIn("content_rule", codes(email_flags(INBOX["E-05"], BLANK, other, offer["terms"])))

    def test_a_conflict_only_the_model_sees_is_left_to_the_creator(self):
        offer = read(INBOX["E-10"], brand="AuralBuds", product_category="audio", fee_amount=800, currency="USD",
                     payment_type="cash", deliverables=REEL)
        offer["flags"] = email_flags(offer["email"], offer["extraction"], PROFILE, offer["terms"],
                                     [{"ask": "No alcohol.", "rule": "No alcohol."}])
        [deal] = deals_for(offer)
        self.assertEqual((deal["category"], deal["next_step"]), ("deal_offer", "negotiate"))
        self.assertIn("possible_conflict", codes(deal["flags"]))

    def test_an_assumed_exchange_rate_or_usage_period_is_announced(self):
        self.assertEqual(profile_warnings(PROFILE), [])
        vague = {**PROFILE, "currency_note": None, "usage_rights_policy": "Longer usage is extra."}
        self.assertEqual(len(profile_warnings(vague)), 2)


class Drafts(unittest.TestCase):
    def test_replies_are_worded_for_whoever_receives_them_in_their_language(self):
        [brand] = deals_for(read(INBOX["E-02"], **DEW_LAB, fee_amount=100000), read(INBOX["E-11"], **DEW_LAB, fee_amount=100000))
        self.assertIn("agency which wrote to me", " ".join(draft_points(brand, PROFILE)))
        [chai] = deals_for(read(INBOX["E-06"], brand="Chai & Co", fee_amount=25000, deliverables=REEL))
        chai["language"] = "hinglish"
        self.assertIn("meri fee INR 40,000 hai", template(chai, draft_points(chai, PROFILE), PROFILE))

    def test_a_draft_cannot_introduce_numbers_links_or_personal_details(self):
        [deal] = deals_for(read(INBOX["E-06"], brand="Chai & Co", fee_amount=25000, payment_type="cash", deliverables=REEL))
        points = ["Say your fee for these deliverables is INR 40,000."]
        ok = "Namaste, thank you for writing. My fee for one reel is INR 40,000. Best, Riya"
        self.assertIsNone(draft_problem(ok, points, deal))
        self.assertIn("unapproved number", draft_problem(f"{ok} My number is 9876543210.", points, deal))
        self.assertIn("personal details", draft_problem(f"{ok} I will send my home address.", points, deal))
        self.assertIn("unapproved number", draft_problem(ok.replace("40,000", "30,000"), points, deal))


if __name__ == "__main__":
    unittest.main()
