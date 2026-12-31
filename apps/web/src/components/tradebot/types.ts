// Response shapes of /api/tradebot/* (apps/server/src/routes/tradebot.ts).
import type {
	BotDonation,
	BotItem,
	BotOffersOff,
	BotOrderOffer,
	BotProduct,
	BotRates,
} from "@hype/contracts/bot-exchange";

export type KeyOrderStatus =
	| "pending"
	| "held"
	| "accepted"
	| "fulfilled"
	| "expired"
	| "cancelled"
	| "failed";

export interface TradebotConfig {
	/** Why the bot sends no offers now; null while it does. */
	botOffersOff: BotOffersOff | null;
	/** A live, unpaused bot is taking new orders. */
	botOnline: boolean;
	/** The bot can send the trade offer for an order; the player can always do it, with the code. */
	botSendsOffers: boolean;
	botSteamId: string;
	enabled: boolean;
	/** What the bot pays for keys and Refined Metal right now. */
	exchange: BotRates;
	keysPerMonth: number;
	keysPerYear: number | null;
	maxMonths: number;
	/** bot = the bot takes orders; paused = switched off; manual = never set up, staff check trades. */
	mode: "bot" | "paused" | "manual";
	/** Staff paused new orders; orders made before go on as usual. */
	ordersPaused: boolean;
	orderTtlMinutes: number;
	plans: { keys: number; months: number }[];
	tradeUrl: string;
}

export interface KeyOrder {
	acceptedAt: string | null;
	/** The grant included the first-subscription bonus month. */
	bonusMonth: boolean;
	/** The bot's own trade offer for it; null = the player sends the items with the code. */
	botOffer: BotOrderOffer | null;
	botSteamId: string;
	code: string;
	createdAt: string;
	expiresAt: string;
	failureReason: string | null;
	fulfilledAt: string | null;
	/** The item to give, `itemCount` of them. */
	give: BotItem;
	id: string;
	itemCount: number;
	lastDecline: {
		at: string | null;
		code: string;
		/** declined by the bot, held for review, or released (trade failed on Steam). */
		kind: "declined" | "held" | "released";
		message: string;
	} | null;
	months: number;
	/** Gems, or credits in cents; 0 for Titan+. */
	payout: number;
	plusUntil: string | null;
	product: BotProduct;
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
	payout: number;
	plusUntil: string | null;
	product: BotProduct;
	receivedAt: string;
	refined: number;
	refund: {
		/** Flagged by the bot's trade verification (Steam rollback). */
		automatic: boolean;
		flaggedAt: string | null;
		flaggedById: string | null;
		note: string;
		/** Gems or credits that were already spent, so not taken back. */
		owedAmount: number;
		reason: "CHARGEBACK" | "STEAM_ROLLBACK" | string;
		/** Gems or credits actually taken back. */
		revokedAmount: number;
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

export interface AdminDonation extends BotDonation {
	name: string;
	steamId: string;
	/** null: no account on the site. */
	userId: string | null;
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
