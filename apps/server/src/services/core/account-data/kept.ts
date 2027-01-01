// The collections an account deletion never changes (mode "keep" in ./policy.ts).

/** Payment records, kept 5 years (CEO decision). */
export const PAYMENT_COLLECTIONS = [
	"checkout_intents",
	"coupon_claims",
	"creator_code_sales",
	"donations",
	"exchange_orders",
	"key_payment_orders",
	"key_payments",
	"key_trade_offers",
	"payment_orders",
	"plus_subscriptions",
	"promotion_claims",
	"renewal_stops",
	"shop_purchases",
	"sponsorship_requests",
	"startup_invoices",
	"startup_orders",
	"supply_orders",
	"tradebot_donations",
	"voucher_uses",
] as const;

/** Never changed by a deletion. */
export const KEEP_COLLECTIONS = new Set<string>([
	...PAYMENT_COLLECTIONS,
	"account_deletions",
	// Which account a player was moved to (#246): what keeps the old one locked.
	"account_moves",
	// Charges Polar took from a banned account, for staff to refund.
	"banned_charges",
	// The append-only currency ledger: other players' balances and the
	// payment records add up against it (retention keeps it protected too).
	"ledger_entries",
	// Ban history, so a deleted account cannot wash a ban.
	"bans",
	"sourcebans_comms",
	"ban_appeals",
	"ban_appeal_messages",
	"secret_santa_bans",
	"gallery_submit_bans",
	"trade_bans",
	"shadow_bans",
	// Strikes never expire, and the third one is a permanent ban (#6444).
	"strikes",
	// The starting credits are once per Steam account (#1716): without its row
	// a deleted account that comes back is a new player again.
	"welcome_boosts",
	// What the anti-cheat saw; goes by itself after a year.
	"anticheat_detections",
	// Append-only item histories; their hooks refuse deletes.
	"item_changes",
	"item_history",
	// Staff logs.
	"rcon_commands",
	"server_logs",
	"server_messages",
	// Kept under the support retention rules (services/retention).
	"application_messages",
	"application_threads",
	"bug_report_messages",
	"bug_reports",
	"map_request_messages",
	"map_request_threads",
	"player_report_messages",
	"player_reports",
	"sponsor_order_messages",
	"sponsor_order_threads",
	"sponsorship_messages",
	"sponsorship_threads",
	"staff_application_votes",
	"staff_applications",
	"support_replies",
	"support_reports",
	"support_tickets",
	"titanium_request_messages",
	"titanium_requests",
]);
