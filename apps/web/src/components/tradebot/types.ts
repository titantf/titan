// Response shapes of /api/tradebot/* (apps/server/src/routes/tradebot.ts).

export type KeyOrderStatus =
	| "pending"
	| "held"
	| "accepted"
	| "fulfilled"
	| "expired"
	| "cancelled"
	| "failed";

export interface TradebotConfig {
	/** A live, unpaused bot is taking new orders. */
	botOnline: boolean;
	botSteamId: string;
	enabled: boolean;
	keysPerMonth: number;
	keysPerYear: number | null;
	maxMonths: number;
	/** bot = key flow; paused = operator switched it off; manual = legacy instructions. */
	mode: "bot" | "paused" | "manual";
	orderTtlMinutes: number;
	plans: { keys: number; months: number }[];
	tradeUrl: string;
}

export interface KeyOrder {
	acceptedAt: string | null;
	/** The grant included the first-subscription bonus month. */
	bonusMonth: boolean;
	botSteamId: string;
	code: string;
	createdAt: string;
	expiresAt: string;
	failureReason: string | null;
	fulfilledAt: string | null;
	id: string;
	keysRequired: number;
	lastDecline: {
		at: string | null;
		code: string;
		/** declined by the bot, held for review, or released (trade failed on Steam). */
		kind: "declined" | "held" | "released";
		message: string;
	} | null;
	months: number;
	plusUntil: string | null;
	refundedAt: string | null;
	status: KeyOrderStatus;
	/** Accepted for longer than expected (staff attention). */
	stuck: boolean;
	tradeOfferId: string | null;
	tradeUrl: string;
}

export interface AdminKeyOrder extends KeyOrder {
	steamId: string;
	user: { avatar: string; name: string };
	userId: string;
}

export interface AdminKeyPayment {
	assetIds: string[];
	bonusMonth: boolean;
	createdAt: string;
	grantedMs: number;
	id: string;
	keys: number;
	months: number;
	note: string;
	orderId: string;
	plusUntil: string | null;
	receivedAt: string;
	refund: {
		/** Flagged by the bot's trade verification (Steam rollback). */
		automatic: boolean;
		flaggedAt: string | null;
		flaggedById: string | null;
		note: string;
		reason: "CHARGEBACK" | "STEAM_ROLLBACK" | string;
		/** Titan+ actually removed (0 = nothing revoked). */
		revokedMs: number;
	} | null;
	source: "bot" | "manual";
	steamId: string;
	tradeId: string | null;
	tradeOfferId: string;
	tradeStatus: number | null;
	user: { avatar: string; name: string };
	userId: string;
	verifiedAt: string | null;
}

export interface Paged<T> {
	items: T[];
	limit: number;
	page: number;
	pages: number;
	total: number;
}

/**
 * Price of `months` — same formula as the server's priceInKeys: full years
 * at the yearly price, the rest monthly but never more than another year.
 */
export function keysFor(config: TradebotConfig, months: number): number {
	const plan = config.plans.find((p) => p.months === months);
	if (plan) {
		return plan.keys;
	}
	const year = config.keysPerYear;
	if (!year || year >= 12 * config.keysPerMonth) {
		return months * config.keysPerMonth;
	}
	return (
		Math.floor(months / 12) * year +
		Math.min((months % 12) * config.keysPerMonth, year)
	);
}
