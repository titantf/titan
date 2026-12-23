// Response shapes of /api/commerce/* (see apps/server/src/routes/commerce/*).
// Request/response contracts shared with native live in @hype/contracts/commerce.
import type { PageResult } from "@hype/contracts/pagination";

export type { PurchaseResult } from "@hype/contracts/commerce";
export type Paged<T> = PageResult<T>;

export interface ShopItem {
	description: string;
	/** A text item's `#RRGGBB|text` (item-effects), null for other items. */
	effect?: string | null;
	featured: boolean;
	id: string;
	image: string;
	legacyId: number | null;
	/** Level range a bought copy rolls in on the server (null: no level). */
	levelRange?: { max: number; min: number } | null;
	name: string;
	/** Base item id of a rarity variant, else null. */
	parentId?: string | null;
	previewable: boolean;
	/** Base price: credits in cents, or gems for gem-priced items. */
	price: number;
	quality: string;
	/** Discount fraction 0..1. */
	sale: number;
	salePrice: number;
	type: string;
	/** Shared text of the item's type (one per type, not per item). */
	typeExplanation?: string | null;
}

/** One rarity of the same base item (TF2 style variants). */
export interface ShopVariant {
	current: boolean;
	id: string;
	image: string;
	name: string;
	quality: string;
	salePrice: number;
}

export interface ShopItemDetail extends ShopItem {
	purchasable: boolean;
	variants?: ShopVariant[];
}

export interface CartLine {
	item: ShopItem;
	lineTotal: number;
	quantity: number;
	unitPrice: number;
}

export interface Cart {
	count: number;
	lines: CartLine[];
	total: number;
}

export interface GiftShop {
	/** Cheat codes (gems, used in game; `Item_CheatCode_<key>`). */
	cheatcodes: ShopItem[];
	exppacks: ShopItem[];
	giftcards: ShopItem[];
	plus: ShopItem[];
}

export interface Recipient {
	avatar: string;
	id: string;
	name: string;
	/** On the site in the last 10 minutes or in game now (#1056). */
	online?: boolean;
	/** Why they are suggested ("Friends", "Traded with you"), or null. */
	reason?: string | null;
	steamId: string;
}

export interface CommerceMeta {
	buyGemsPerRefined: number;
	categories: string[];
	checkout: {
		exchange: boolean;
		expPack: boolean;
		giftcard: boolean;
		titanPlus: boolean;
	};
	sellGemCreditCents: number;
	steamGroupUrl: string;
	/** The site's Steam trade link; null when it takes no manual Steam trade. */
	tradeUrl: string | null;
	withdrawGemsPerRefined: number;
}

export interface PlusStatus {
	active: boolean;
	firstTimeOffer: boolean;
	lifetime: boolean;
	/**
	 * Loyalty: whole months with Titan+ (time actually used, every stretch
	 * added up; the free trial and prepaid time still to come do not count).
	 * Worked out by the server (services/commerce/plus-loyalty.ts).
	 */
	loyalty: { months: number };
	plusUntil: string | null;
	trialClaimed: boolean;
}

export interface TopSubscriber {
	avatar: string;
	name: string;
	nameColor: string;
	rank: number;
	steamId: string;
	totalCents: number;
	userId: string;
}

/** All supporter money this month vs the real game-server cost, in USD (GET /api/servers/costs, #954). */
export interface MonthlyGoal {
	/** Currency of `raisedCents` / `targetCents`: always "USD". */
	currency: string;
	/** Money in a currency with no stored rate yet (not counted toward the goal). */
	otherCurrencies?: { amountCents: number; currency: string }[];
	raisedCents: number;
	targetCents: number;
}

/** The Titan+ price by card, as set on the Polar product. */
export interface CardPlan {
	amountCents: number;
	currency: string;
	/** "month", "year", … */
	interval: string;
	intervalCount: number;
}

export interface PlusPage {
	/** Null while card payments are off or the price could not be read. */
	cardPlan: CardPlan | null;
	checkoutAvailable: boolean;
	/** Null while the real server cost is unknown: the goal card is hidden. */
	goal: MonthlyGoal | null;
	status: PlusStatus | null;
	steamGroupUrl: string;
	topSubscribers: TopSubscriber[];
	/** The site's Steam trade link; null when it takes no manual Steam trade. */
	tradeUrl: string | null;
}

export interface PlusSettings {
	background: string;
	customTitle: string;
	customTitleColor: string;
	customUrl: string;
	nameColor: string;
	targetHudColor: string;
	trailColor: string;
	trailType: number;
}

export type OrderStatus =
	| "awaiting_payment"
	/** Metal order: waiting for staff to confirm the Steam trade. */
	| "awaiting_trade"
	| "pending"
	| "delivered"
	| "failed"
	| "refunded"
	/** A gem withdrawal the player took back before staff started on it. */
	| "cancelled";

export type OrderType =
	| "Buy Gems"
	| "Sell Gems"
	| "Withdraw Gems"
	| "Buy Credits"
	| "Buy Keys"
	| "Buy Refined";

export interface ExchangeOrder {
	amount: number;
	/** The player may still cancel it (a gem withdrawal nobody started on). */
	cancellable?: boolean;
	date: string;
	gemsSpent: number;
	id: string;
	invoice: number | null;
	/** Metal orders: Refined Metal the player stated (0 for every other order). */
	metalRefined?: number;
	/** Metal orders: why a closed order was closed. */
	note?: string;
	priceCents: number;
	status: OrderStatus;
	txHash: string;
	type: OrderType;
}

/** One row of the staff delivery queue: a player's open orders of one type. */
export interface QueueRow {
	amount: number;
	count: number;
	date: string;
	status: OrderStatus;
	type: OrderType;
	user: {
		avatar: string;
		gems: number;
		id: string;
		name: string;
		steamId: string;
		tradeUrl: string;
	};
}

export interface StockInfo {
	key: { priceCents: number; quantity: number };
	refined: { priceCents: number; quantity: number };
}

export interface ExchangeOverview {
	hasTradeUrl: boolean;
	lastActivity: string | null;
	pendingQueue: number;
	recent: ExchangeOrder[];
	stock: StockInfo;
	transactions: number;
	wallets: { credits: number; gems: number; luckycoins: number; xp: number };
}

export interface OrderHistory extends Paged<ExchangeOrder> {
	pendingCount: number;
}

export interface RedeemHistoryItem {
	claimedAt: string;
	code: string;
	comments: string;
	id: string;
	legacyId: number | null;
	reward: string;
}

export interface BillingSubscription {
	/** Cancelled: it ends with the paid period. */
	cancelAtPeriodEnd: boolean;
	currentPeriodEnd: string | null;
	/** Polar's word: "active", "past_due", … */
	status: string;
}

export interface BillingHistory {
	donations: {
		amountCents: number;
		currency: string;
		date: string | null;
		id: string;
		invoice: number | null;
		months: number;
	}[];
	gems: ExchangeOrder[];
	giftcards: {
		code: string;
		createdAt: string;
		creditsCents: number;
		id: string;
		redeemed: boolean;
	}[];
	payments: {
		amountCents: number;
		createdAt: string;
		currency: string;
		id: string;
		productName: string;
		slug: string;
		status: string;
	}[];
	/** The Titan+ card subscription that still runs, or null. */
	subscription: BillingSubscription | null;
}
