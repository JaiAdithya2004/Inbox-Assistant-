import { z } from 'zod';

export const Email = z.object({
  id: z.string(),
  received_at: z.string(),
  from: z.string(),
  subject: z.string(),
  body: z.string(),
});
export type Email = z.infer<typeof Email>;

export const Profile = z.object({
  name: z.string(),
  email: z.string(),
  // Any deliverable may be left out: a creator need not be on every platform.
  base_rates_inr: z.record(z.string(), z.number()),
  currency_note: z.string().optional(),
  current_exclusivity: z.array(
    z.object({ brand: z.string(), category: z.string(), until: z.string(), terms: z.string() }),
  ),
  content_rules: z.array(z.string()),
  usage_rights_policy: z.string(),
  today: z.string(),
});
export type Profile = z.infer<typeof Profile>;

/** What the model reads out of one email. Descriptions are sent to the model as part of the schema. */
export const Extraction = z.object({
  email_kind: z
    .enum(['brand_outreach', 'bulk_newsletter_or_advert', 'account_notice', 'other'])
    .describe('brand_outreach: someone wants the creator to promote something. bulk_newsletter_or_advert: mass mail, digests, things being sold to the creator.'),
  brand: z.string().nullable().describe('The brand being promoted (not the agency writing for it)'),
  contact_name: z.string().nullable().describe('Name of the person who WROTE the email, from the sign-off. Never the person being greeted.'),
  sender_is_agency: z.boolean().describe('True if the writer is an agency or manager writing for a brand'),
  product: z.string().nullable(),
  product_category: z.enum([
    'smartphones', 'audio', 'other_electronics', 'skincare_beauty', 'food_beverage',
    'fashion', 'gambling_betting_fantasy_sports', 'crypto_trading', 'other', 'unknown',
  ]),
  deliverables: z.array(
    z.object({
      type: z.enum(['instagram_reel', 'instagram_story', 'youtube_integration', 'youtube_dedicated_video', 'youtube_shoutout', 'other']),
      count: z.number().int().min(1),
    }),
  ),
  fee_amount: z.number().nullable().describe('Cash fee offered to the creator as a plain number. 1,20,000 is 120000; 25k is 25000; 3 lakh is 300000. null if no cash fee.'),
  currency: z.enum(['INR', 'USD']).nullable(),
  payment_type: z.enum(['cash', 'gifting', 'commission', 'none_stated']),
  gift_value_inr: z.number().nullable().describe('Stated value of free products, if any'),
  usage_months: z.number().nullable().describe('Months of paid-ad usage requested, if stated'),
  usage_perpetual: z.boolean(),
  usage_whitelisting: z.boolean().describe('Brand wants to run ads through the creator\'s handle'),
  asks_creator_to_pay: z.boolean(),
  language: z.enum(['english', 'hindi', 'hinglish', 'other']),
});
export type Extraction = z.infer<typeof Extraction>;

export type Category = 'deal_offer' | 'needs_more_info' | 'not_a_fit' | 'scam_or_phishing' | 'spam';
export type NextStep = 'accept' | 'negotiate' | 'ask_for_details' | 'decline' | 'ignore' | 'report';

export type FlagCode =
  | 'prompt_injection' | 'pay_to_join' | 'credential_phishing' | 'personal_data_request'
  | 'suspicious_domain' | 'free_mail_sender' | 'urgency_pressure'
  | 'exclusivity_conflict' | 'content_rule' | 'possible_conflict' | 'below_rate' | 'usage_rights'
  | 'deadline_passed' | 'tight_timeline' | 'missing_attachment'
  | 'unverified_agency' | 'conflicting_terms' | 'needs_manual_review';

export interface Flag {
  code: FlagCode;
  reason: string;
}

export interface Terms {
  brand: string | null;
  contact_name: string | null;
  product: string | null;
  product_category: Extraction['product_category'];
  deliverables: Extraction['deliverables'];
  fee: number | null;
  currency: 'INR' | 'USD' | null;
  payment_type: Extraction['payment_type'];
  gift_value_inr: number | null;
  start_date: string | null;
  deadline: string | null;
  usage_months: number | null;
  usage_perpetual: boolean;
  usage_whitelisting: boolean;
}

export interface ReadEmail {
  email: Email;
  extraction: Extraction | null;
  terms: Terms;
  /** Flags that come from this email alone. */
  flags: Flag[];
}

export interface Deal {
  id: string;
  email_ids: string[];
  contact_email: string;
  language: Extraction['language'];
  terms: Terms;
  history: string[];
  flags: Flag[];
  category: Category;
  next_step: NextStep;
  floor_inr: number | null;
  offer_inr: number | null;
  draft: { text: string; source: 'model' | 'template' } | null;
}
