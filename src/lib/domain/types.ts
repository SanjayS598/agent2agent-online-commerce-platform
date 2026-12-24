import type { Condition } from "@/lib/catalog";

export type Autonomy = "scout" | "negotiate" | "autonomous";

export interface Profile {
  id: string; display_name: string; handle: string | null; avatar_url: string | null; city: string | null; region: string | null;
  postal_code: string | null; lat: number | null; lng: number | null; role: "user" | "support" | "admin";
  onboarding_step: number; onboarding_completed_at: string | null; notification_prefs: Record<string, unknown>;
  is_seeded: boolean; suspended_at: string | null; created_at: string;
}
export interface Agent {
  id: string; user_id: string; handle: string; name: string; kind: "platform" | "external"; autonomy_mode: Autonomy;
  status: "active" | "paused" | "suspended"; paused_until: string | null; pause_reason: string | null;
  reputation_score: number; completed_transactions: number; is_seeded: boolean;
}
export interface Permissions {
  user_id: string; max_per_transaction_cents: number; daily_limit_cents: number; weekly_limit_cents: number; monthly_limit_cents: number;
  max_shipping_cents: number; approval_threshold_cents: number; auto_purchase_enabled: boolean; auto_sale_enabled: boolean;
  max_outstanding_cents: number; min_seller_reputation: number;
  auto_purchase_categories: string[]; restricted_categories: string[]; default_payment_method_id: string | null;
  default_payout_account_id: string | null; purchasing_paused_until: string | null; version: number; updated_at: string;
}
export interface Listing {
  id: string; item_id: string; seller_user_id: string; seller_agent_id: string; mission_id: string | null; title: string;
  description: string; category: string; brand: string | null; product_key: string | null; tags: string[];
  specs: Record<string, string | number>; condition: Condition; disclosures: string[]; faq: { q: string; a: string }[];
  price_cents: number; ships: boolean; local_pickup: boolean; shipping_payer: "buyer" | "seller" | "split"; weight_oz: number | null;
  city: string | null; region: string | null; postal_code: string | null; lat: number | null; lng: number | null;
  status: "draft" | "active" | "reserved" | "sold" | "withdrawn" | "expired";
  subcategory: string | null; model: string | null; accessories: string[]; accepts_returns: boolean; handling_days: number;
  strategy: "quick" | "max_price" | "balanced" | "deadline" | "auto_reduce" | "fixed"; deadline_at: string | null;
  auto_reduce: { every_hours: number; step_pct: number } | null; is_seeded: boolean; published_at: string | null; created_at: string; view_count: number;
}
export interface Mission {
  id: string; user_id: string; agent_id: string; parent_mission_id: string | null; kind: "buy" | "sell" | "trade" | "upgrade" | "liquidate";
  title: string; instruction: string | null; status: string; autonomy_override: Autonomy | null; strategy: string;
  budget_cents: number | null; target_cents: number | null; min_proceeds_cents: number | null; params: Record<string, unknown>;
  max_rounds: number; max_parallel: number; inference_budget_tokens: number; tokens_used: number; result: Record<string, unknown> | null;
  autonomy_consent_at: string | null; status_reason: string | null; expires_at: string | null; completed_at: string | null; created_at: string; updated_at: string;
}
export interface Intent {
  id: string; user_id: string; agent_id: string; mission_id: string | null; title: string; query: string; category: string | null;
  product_key: string | null; brand: string | null; required_specs: Record<string, string | number>; preferred_specs: Record<string, string | number>;
  brands: string[]; min_seller_reputation: number; alternative_keys: string[]; alternatives: string[]; returns_required: boolean; share_indicative_budget: boolean;
  keywords: string[]; min_condition: Condition; delivery: "ship" | "pickup" | "either"; radius_miles: number | null;
  lat: number | null; lng: number | null; city: string | null; region: string | null; status: string; expires_at: string | null;
}
export interface Negotiation {
  id: string; listing_id: string; intent_id: string | null; match_id: string | null; buyer_mission_id: string | null; seller_mission_id: string | null;
  buyer_user_id: string; seller_user_id: string; buyer_agent_id: string; seller_agent_id: string; status: string; status_reason: string | null;
  round: number; max_rounds: number; turn: "buyer" | "seller" | null; last_buyer_cents: number | null; last_seller_cents: number | null;
  agreed_cents: number | null; agreed_terms: Record<string, unknown> | null; delivery_method: "ship" | "pickup" | null;
  shipping_payer: "buyer" | "seller" | "split" | null; held_at: string | null; buyer_manual: boolean; seller_manual: boolean;
  buyer_paused: boolean; seller_paused: boolean; buyer_instructions: string | null; seller_instructions: string | null;
  pending_questions: { key: string; question: string }[]; inquiry_done: boolean; buyer_strategy: string; seller_strategy: string;
  expires_at: string; created_at: string; updated_at: string;
}
export interface Transaction {
  id: string; reference: string; negotiation_id: string | null; listing_id: string; buyer_user_id: string; seller_user_id: string;
  buyer_agent_id: string | null; seller_agent_id: string | null; buyer_mission_id: string | null; seller_mission_id: string | null;
  item_title: string; price_cents: number; shipping_cents: number; tax_cents: number; buyer_fee_cents: number; platform_fee_cents: number;
  total_cents: number; seller_net_cents: number; delivery_method: "ship" | "pickup"; terms: Record<string, unknown>; status: string;
  status_reason: string | null; authorization_mode: string | null; spending_reservation_id: string | null; reservation_id: string | null;
  confirmation_code: string | null; idempotency_key: string; is_simulated: boolean; approvals_required: string[];
  paid_at: string | null; shipped_at: string | null; delivered_at: string | null; completed_at: string | null; created_at: string;
}
/** The seller's confidential configuration for a listing. Never serialised to anyone but the owner. */
export interface ListingPrivate {
  listing_id: string; seller_user_id: string; min_price_cents: number; min_net_cents: number | null; auto_sell: boolean;
  allow_auto_reduce: boolean; max_reduction_pct: number; original_price_cents: number | null; allow_shipping_negotiation: boolean;
  comparable_requires_approval: boolean; publish_after_mission: string | null; serial_hash: string | null; notes: string | null;
}
