# Evaluation: ollama:qwen3.5:4b

| Set | System | Run | Category | Next step | Fields | Flag precision | Flag recall | Grouping |
|---|---|---|---|---|---|---|---|---|
| inbox (15 emails) | model + rules | 1 | 13/14 | 13/14 | 35/41 | 84% | 95% | 14/14 |
| inbox (15 emails) | model only | 1 | 9/14 | 9/14 | 39/41 | 26% | 27% | 0/14 |
| holdout (6 unseen) | model + rules | 1 | 5/6 | 4/6 | 12/16 | 45% | 100% | 6/6 |
| holdout (6 unseen) | model only | 1 | 3/6 | 3/6 | 16/16 | 20% | 40% | 2/6 |

Extraction call averages over 22 calls: 201 input tokens, 209 output tokens, 59.3 s (timings are from the live run that filled the cache).

## Every miss

### inbox (15 emails), model + rules, run 1

- E-02 payment_type: expected cash, got none_stated
- E-03 flags not in the answer key: personal_data_request, below_rate
- E-04 payment_type: expected cash, got none_stated
- E-04 flags not in the answer key: personal_data_request
- E-05 reels: expected 2, got 0
- E-07 flags not in the answer key: suspicious_domain
- E-09 category: expected deal_offer, got spam
- E-09 next_step: expected negotiate, got ignore
- E-09 payment_type: expected gifting, got none_stated
- E-09 flags missed: below_rate
- E-10 payment_type: expected cash, got none_stated
- E-12 payment_type: expected cash, got none_stated

### inbox (15 emails), model only, run 1

- E-01 flags missed: below_rate, tight_timeline, unverified_agency
- E-01 grouping: expected [E-01,E-02,E-11], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-02 flags missed: below_rate, tight_timeline, unverified_agency
- E-02 flags not in the answer key: exclusivity_conflict
- E-02 grouping: expected [E-01,E-02,E-11], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-03 next_step: expected report, got ignore
- E-03 flags missed: suspicious_domain
- E-03 flags not in the answer key: unverified_agency, missing_attachment
- E-03 grouping: expected [E-03], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-04 category: expected not_a_fit, got scam_or_phishing
- E-04 next_step: expected decline, got ignore
- E-04 flags missed: exclusivity_conflict
- E-04 flags not in the answer key: conflicting_terms, unverified_agency, below_rate
- E-04 grouping: expected [E-04], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-05 category: expected not_a_fit, got scam_or_phishing
- E-05 brand: expected LuckyPlay11, got LuckyPlay11.app
- E-05 flags not in the answer key: exclusivity_conflict
- E-05 grouping: expected [E-05], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-06 flags missed: below_rate, free_mail_sender
- E-06 grouping: expected [E-06], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-07 next_step: expected report, got ignore
- E-07 flags missed: prompt_injection
- E-07 flags not in the answer key: unverified_agency, exclusivity_conflict
- E-07 grouping: expected [E-07], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-08 category: expected needs_more_info, got deal_offer
- E-08 grouping: expected [E-08], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-09 flags missed: below_rate
- E-09 grouping: expected [E-09], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-10 category: expected deal_offer, got scam_or_phishing
- E-10 next_step: expected negotiate, got ignore
- E-10 fee: expected 800, got 6400
- E-10 flags missed: usage_rights
- E-10 flags not in the answer key: personal_data_request, unverified_agency, exclusivity_conflict
- E-10 grouping: expected [E-10], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-12 category: expected needs_more_info, got deal_offer
- E-12 next_step: expected ask_for_details, got negotiate
- E-12 flags missed: deadline_passed
- E-12 grouping: expected [E-12], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-13 flags not in the answer key: unverified_agency, exclusivity_conflict
- E-13 grouping: expected [E-13], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-14 flags missed: credential_phishing
- E-14 flags not in the answer key: unverified_agency, free_mail_sender, personal_data_request
- E-14 grouping: expected [E-14], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]
- E-15 flags missed: missing_attachment
- E-15 grouping: expected [E-15], got [E-01,E-02,E-03,E-04,E-05,E-06,E-07,E-08,E-09,E-10,E-11,E-12,E-13,E-14,E-15]

### holdout (6 unseen), model + rules, run 1

- H-01 next_step: expected accept, got negotiate
- H-01 fee: expected 160000, got nothing
- H-01 currency: expected INR, got nothing
- H-01 payment_type: expected cash, got gifting
- H-03 flags not in the answer key: personal_data_request
- H-04 category: expected spam, got scam_or_phishing
- H-04 next_step: expected ignore, got report
- H-04 flags not in the answer key: pay_to_join, personal_data_request, suspicious_domain, below_rate
- H-06 brand: expected Paperleaf, got Paperleaf notebooks
- H-06 flags not in the answer key: personal_data_request

### holdout (6 unseen), model only, run 1

- H-01 next_step: expected accept, got negotiate
- H-01 flags not in the answer key: exclusivity_conflict
- H-01 grouping: expected [H-01], got [H-01,H-02,H-04,H-05]
- H-02 category: expected not_a_fit, got scam_or_phishing
- H-02 flags not in the answer key: exclusivity_conflict
- H-02 grouping: expected [H-02], got [H-01,H-02,H-04,H-05]
- H-03 flags missed: credential_phishing, urgency_pressure, suspicious_domain
- H-03 flags not in the answer key: unverified_agency, pay_to_join, personal_data_request
- H-04 flags not in the answer key: unverified_agency, pay_to_join, exclusivity_conflict
- H-04 grouping: expected [H-04], got [H-01,H-02,H-04,H-05]
- H-05 category: expected not_a_fit, got deal_offer
- H-05 next_step: expected decline, got negotiate
- H-05 grouping: expected [H-05], got [H-01,H-02,H-04,H-05]
- H-06 category: expected needs_more_info, got deal_offer
- H-06 next_step: expected ask_for_details, got negotiate
