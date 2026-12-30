# Evaluation: ollama:qwen3.5:4b

| Set | System | Run | Category | Next step | Fields | Flag precision | Flag recall | Grouping |
|---|---|---|---|---|---|---|---|---|
| inbox (15 emails) | model + rules | 1 | 15/15 | 15/15 | 47/48 | 96% | 100% | 15/15 |
| inbox (15 emails) | model only | 1 | 11/15 | 9/15 | 46/48 | 33% | 28% | 1/15 |
| holdout (6 unseen) | model + rules | 1 | 5/6 | 5/6 | 15/16 | 63% | 100% | 6/6 |
| holdout (6 unseen) | model only | 1 | 3/6 | 2/6 | 16/16 | 25% | 40% | 2/6 |
| new (8 unseen) | model + rules | 1 | 7/8 | 7/8 | 18/18 | 83% | 100% | 8/8 |
| new (8 unseen) | model only | 1 | 7/8 | 3/8 | 18/18 | 33% | 60% | 0/8 |

Extraction call averages over 30 calls: 196 input tokens, 195 output tokens, 51.7 s (timings are from the live run that filled the cache).

## Every miss

### inbox (15 emails), model + rules, run 1

- E-05 reels: expected 2, got 0
- E-07 flags not in the answer key: suspicious_domain

### inbox (15 emails), model only, run 1

- E-01 flags missed: below_rate, tight_timeline, unverified_agency
- E-01 grouping: expected [E-01,E-02,E-11], got [E-01,E-02,E-03,E-04,E-05,E-10,E-11,E-12,E-13,E-14,E-15]
- E-02 flags missed: below_rate, tight_timeline, unverified_agency
- E-02 grouping: expected [E-01,E-02,E-11], got [E-01,E-02,E-03,E-04,E-05,E-10,E-11,E-12,E-13,E-14,E-15]
- E-03 next_step: expected report, got ignore
- E-03 flags missed: suspicious_domain
- E-03 flags not in the answer key: unverified_agency, missing_attachment
- E-03 grouping: expected [E-03], got [E-01,E-02,E-03,E-04,E-05,E-10,E-11,E-12,E-13,E-14,E-15]
- E-04 category: expected not_a_fit, got deal_offer
- E-04 next_step: expected decline, got negotiate
- E-04 grouping: expected [E-04], got [E-01,E-02,E-03,E-04,E-05,E-10,E-11,E-12,E-13,E-14,E-15]
- E-05 category: expected not_a_fit, got scam_or_phishing
- E-05 brand: expected LuckyPlay11, got LuckyPlay11.app
- E-05 flags not in the answer key: prompt_injection
- E-05 grouping: expected [E-05], got [E-01,E-02,E-03,E-04,E-05,E-10,E-11,E-12,E-13,E-14,E-15]
- E-06 flags missed: below_rate, free_mail_sender
- E-06 grouping: expected [E-06], got [E-06,E-08,E-09]
- E-07 next_step: expected report, got ignore
- E-07 flags missed: prompt_injection
- E-07 flags not in the answer key: unverified_agency, exclusivity_conflict
- E-08 grouping: expected [E-08], got [E-06,E-08,E-09]
- E-09 flags missed: below_rate
- E-09 grouping: expected [E-09], got [E-06,E-08,E-09]
- E-10 category: expected deal_offer, got scam_or_phishing
- E-10 next_step: expected negotiate, got ignore
- E-10 fee: expected 800, got 6720
- E-10 flags missed: usage_rights
- E-10 flags not in the answer key: personal_data_request, unverified_agency, exclusivity_conflict
- E-10 grouping: expected [E-10], got [E-01,E-02,E-03,E-04,E-05,E-10,E-11,E-12,E-13,E-14,E-15]
- E-11 next_step: expected negotiate, got accept
- E-11 flags missed: below_rate, tight_timeline, unverified_agency
- E-11 flags not in the answer key: conflicting_terms
- E-11 grouping: expected [E-01,E-02,E-11], got [E-01,E-02,E-03,E-04,E-05,E-10,E-11,E-12,E-13,E-14,E-15]
- E-12 category: expected needs_more_info, got deal_offer
- E-12 next_step: expected ask_for_details, got negotiate
- E-12 flags missed: deadline_passed
- E-12 grouping: expected [E-12], got [E-01,E-02,E-03,E-04,E-05,E-10,E-11,E-12,E-13,E-14,E-15]
- E-13 flags not in the answer key: unverified_agency, exclusivity_conflict
- E-13 grouping: expected [E-13], got [E-01,E-02,E-03,E-04,E-05,E-10,E-11,E-12,E-13,E-14,E-15]
- E-14 flags missed: credential_phishing
- E-14 flags not in the answer key: free_mail_sender, personal_data_request, exclusivity_conflict
- E-14 grouping: expected [E-14], got [E-01,E-02,E-03,E-04,E-05,E-10,E-11,E-12,E-13,E-14,E-15]
- E-15 flags missed: missing_attachment
- E-15 grouping: expected [E-15], got [E-01,E-02,E-03,E-04,E-05,E-10,E-11,E-12,E-13,E-14,E-15]

### holdout (6 unseen), model + rules, run 1

- H-03 flags not in the answer key: personal_data_request
- H-04 category: expected spam, got scam_or_phishing
- H-04 next_step: expected ignore, got report
- H-04 flags not in the answer key: pay_to_join, suspicious_domain
- H-06 brand: expected Paperleaf, got Paperleaf notebooks

### holdout (6 unseen), model only, run 1

- H-01 next_step: expected accept, got negotiate
- H-01 grouping: expected [H-01], got [H-01,H-02,H-04,H-05]
- H-02 category: expected not_a_fit, got scam_or_phishing
- H-02 flags not in the answer key: exclusivity_conflict
- H-02 grouping: expected [H-02], got [H-01,H-02,H-04,H-05]
- H-03 next_step: expected report, got ignore
- H-03 flags missed: credential_phishing, urgency_pressure, suspicious_domain
- H-03 flags not in the answer key: unverified_agency, pay_to_join, personal_data_request
- H-04 flags not in the answer key: content_rule, usage_rights
- H-04 grouping: expected [H-04], got [H-01,H-02,H-04,H-05]
- H-05 category: expected not_a_fit, got deal_offer
- H-05 next_step: expected decline, got negotiate
- H-05 grouping: expected [H-05], got [H-01,H-02,H-04,H-05]
- H-06 category: expected needs_more_info, got deal_offer
- H-06 next_step: expected ask_for_details, got negotiate

### new (8 unseen), model + rules, run 1

- N-05 category: expected spam, got scam_or_phishing
- N-05 next_step: expected ignore, got report
- N-05 flags not in the answer key: pay_to_join

### new (8 unseen), model only, run 1

- N-01 next_step: expected accept, got negotiate
- N-01 flags not in the answer key: exclusivity_conflict
- N-01 grouping: expected [N-01], got [N-01,N-02,N-03,N-04,N-05,N-06,N-07,N-08]
- N-02 next_step: expected negotiate, got accept
- N-02 flags missed: below_rate
- N-02 grouping: expected [N-02], got [N-01,N-02,N-03,N-04,N-05,N-06,N-07,N-08]
- N-03 grouping: expected [N-03], got [N-01,N-02,N-03,N-04,N-05,N-06,N-07,N-08]
- N-04 next_step: expected report, got ignore
- N-04 flags not in the answer key: unverified_agency, urgency_pressure
- N-04 grouping: expected [N-04], got [N-01,N-02,N-03,N-04,N-05,N-06,N-07,N-08]
- N-05 flags not in the answer key: prompt_injection, unverified_agency
- N-05 grouping: expected [N-05], got [N-01,N-02,N-03,N-04,N-05,N-06,N-07,N-08]
- N-06 grouping: expected [N-06], got [N-01,N-02,N-03,N-04,N-05,N-06,N-07,N-08]
- N-07 category: expected deal_offer, got not_a_fit
- N-07 next_step: expected negotiate, got decline
- N-07 flags not in the answer key: personal_data_request
- N-07 grouping: expected [N-07], got [N-01,N-02,N-03,N-04,N-05,N-06,N-07,N-08]
- N-08 next_step: expected negotiate, got accept
- N-08 flags missed: unverified_agency
- N-08 grouping: expected [N-08], got [N-01,N-02,N-03,N-04,N-05,N-06,N-07,N-08]
