// Static data ported from the legacy PHP pages (support.php, order.php,
// invoice.php, sponsorship.php, apply.php).

import type { StartupPlan } from "@hype/db";
import { SITE_ORIGIN } from "../../lib/site";
import { SITE_TRADE_URL } from "../commerce/constants";

/** Public site origin used in staff links (Discord embeds, RSS). */
export const SITE_URL = SITE_ORIGIN;

/** order.php plans: USD price (cents) and the TF2 key equivalent. */
export const STARTUP_PLAN_INFO: Record<
	StartupPlan,
	{ cents: number; keys: number; months: number; itemId: string }
> = {
	Annually: {
		cents: 7999,
		itemId: "startup_annually",
		keys: 48,
		months: 12,
	},
	Biannually: {
		cents: 3999,
		itemId: "startup_biannually",
		keys: 24,
		months: 6,
	},
	Monthly: { cents: 699, itemId: "startup_monthly", keys: 4, months: 1 },
};

/** Renewal invoice item ids (legacy also used "startup_yearly" for annual). */
export const STARTUP_RENEWAL_ITEM_IDS = [
	"startup_monthly",
	"startup_biannually",
	"startup_annually",
	"startup_yearly",
] as const;

/** Region / gamemode change service charge (FAQ): 1 key or 2.49 USD. */
export const STARTUP_MODIFICATION = { cents: 249, keys: 1 } as const;

/** order.php region list. */
export const STARTUP_REGIONS = [
	"Tokyo, Japan",
	"Seoul, South Korea",
	"Singapore, Singapore",
	"Amsterdam, Netherlands",
	"Paris, France",
	"Frankfurt, Germany",
	"Nuremberg, Germany",
	"Falkenstein, Germany",
	"Helsinki, Finland",
	"London, United Kingdom",
	"Atlanta, United States",
	"New York (NJ), United States",
	"Chicago, United States",
	"Dallas, United States",
	"Los Angeles, United States",
	"Miami, United States",
	"Seattle, United States",
	"Silicon Valley, United States",
	"Toronto, Canada",
	"Sydney, Australia",
] as const;

/** order.php "servers we need your help to host". */
export const STARTUP_SUGGESTIONS = [
	{ name: "Hightower", note: "Stock or x10" },
	{ name: "2Fort", note: "Stock or x10" },
	{ name: "Turbine", note: "Stock or x10" },
	{ name: "Harvest", note: "Stock or x10" },
	{ name: "Dustbowl", note: "Stock or x10" },
	{ name: "Payload", note: "Stock or x10" },
	{ name: "Deathrun", note: "" },
	{ name: "Freak Fortress", note: "" },
	{ name: "Surf", note: "" },
	{ name: "Jump", note: "" },
	{ name: "Trade", note: "" },
] as const;

/** Unpaid invoices expire 10 days (864000 s) after issue; renewals are issued 10 days before due. */
export const INVOICE_WINDOW_MS = 864_000 * 1000;
/** Reminder window: 7 days (604800 s). */
export const REMINDER_WINDOW_MS = 604_800 * 1000;

/**
 * Manual payment channels (invoice.php / server.php). The Steam trade offer is
 * the SITE_TRADE_URL setting; null when unset, then only PayPal is offered.
 */
export const PAYMENT_CHANNELS = {
	paypalMe: "https://www.paypal.me/titantf",
	steamTradeOffer: SITE_TRADE_URL,
} as const;

/** invoice.php: price → number of Mann Co. Supply Crate Keys. */
export function keysForCents(cents: number): number | null {
	const plan = Object.values(STARTUP_PLAN_INFO).find((p) => p.cents === cents);
	if (plan) {
		return plan.keys;
	}
	return cents === STARTUP_MODIFICATION.cents
		? STARTUP_MODIFICATION.keys
		: null;
}

export function payOptions(cents: number): {
	keys: number | null;
	paypal: string;
	steam: string | null;
} {
	return {
		keys: keysForCents(cents),
		paypal: `${PAYMENT_CHANNELS.paypalMe}/${(cents / 100).toFixed(2)}USD`,
		steam: PAYMENT_CHANNELS.steamTradeOffer,
	};
}

/** Legacy CalculateLevel(score) (one implementation: services/core/level). */
export { calculateLevel as levelFromScore } from "../core/level";

/** Text field limits from the legacy forms (maxlength 8000; "additional" 10000). */
export const MAX_TEXT = 8000;
export const MAX_LONG_TEXT = 10_000;
