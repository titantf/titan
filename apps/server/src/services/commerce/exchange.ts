// Gems exchange (gems.php + external/exchange/*): sell gems for credits,
// withdraw gems as TF2 refined metal (manual delivery queue), history and
// stock. Staff tools live in ./exchange-admin, real-money TF2 orders in
// ./exchange-tf2.
import { createHash } from "node:crypto";

import {
	ExchangeOrderModel,
	type ExchangeOrderStatus,
	type ExchangeOrderType,
	type ExchangePayoutState,
	mongoose,
	StockModel,
	type StockType,
} from "@hype/db";
import { createdAtOf, isoOrNull } from "@hype/db/lib/created-at";
import { withdrawableGemsOf } from "@hype/db/lib/gem-parts";
import { pageResult } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";
import { applyDeltas, type Balances, debit } from "@hype/db/lib/wallet";
import {
	LIST_SEARCH_MAX_TIME_MS,
	searchWords,
	underSearchCap,
} from "../core/list-search";
import {
	MAX_EXCHANGE_AMOUNT,
	SCRAP_PER_REFINED,
	SELL_GEM_CREDIT_CENTS,
	WITHDRAW_GEMS_PER_REFINED,
} from "./constants";
import { CommerceError, isDuplicateKey } from "./errors";
import { alertExchangeOrder } from "./exchange-alert";
import {
	isItemOrder,
	itemDelivery,
	type OrderItemLean,
	serializeOrderItems,
} from "./item-order";
import { orderWordsFilter } from "./order-search";
import { sortBy } from "./sort";
import { assertTradeUrl, hasOwnTradeUrl } from "./trade-url";
import type { ClientSession, ObjectId } from "./types";
import { getProfileByUserId } from "./users";
import { assertMayWithdraw, readSteamBans } from "./withdrawal-rules";

type Id = string | ObjectId;

export interface ExchangeOrderLean {
	_id: ObjectId;
	amount: number;
	/** Absent on a legacy row whose date was NULL: see `orderDate`. */
	date?: Date | null;
	gemsSpent?: number;
	/** Withdrawals: gems of it from the withdrawable part; absent = not checked. */
	gemsWithdrawable?: number | null;
	/** When it was delivered, failed, given back or cancelled. */
	handledAt?: Date | null;
	/** Staff member who closed it (deliver / fail / refund). */
	handledById?: ObjectId | null;
	/** The picked TF2 items of a withdrawal (./item-withdraw). */
	items?: OrderItemLean[] | null;
	legacyId?: unknown;
	/** Metal orders (./metal-orders): refined metal the player stated. */
	metalRefined?: number;
	note?: string;
	/** TF2 card orders (./exchange-tf2): the PaymentOrder that paid it. */
	paymentOrderId?: ObjectId | null;
	/** Set once staff handed the withdrawal to the trade bot. */
	payout?: {
		/** The player accepted, and Steam has not finished the trade since. */
		acceptedAt?: Date | null;
		/** When the bot confirmed its offer: from then on the player sees it. */
		activeAt?: Date | null;
		offerIds?: string[] | null;
		reason?: string | null;
		state: ExchangePayoutState;
		tradeOfferId?: string | null;
	} | null;
	priceCents?: number;
	status: ExchangeOrderStatus;
	stockReserved?: number;
	type: ExchangeOrderType;
	userId: ObjectId;
}

/** When the order was placed: its date, else its creation time. */
export const orderDate = (
	order: Pick<ExchangeOrderLean, "_id" | "date"> & { createdAt?: Date | null }
): Date =>
	order.date instanceof Date
		? order.date
		: createdAtOf({ _id: order._id, createdAt: order.createdAt });

/** Legacy "transaction hash": sha256("<id>-<unix date>"). */
export const txHash = (
	order: Pick<ExchangeOrderLean, "_id" | "date" | "legacyId">
) =>
	createHash("sha256")
		.update(
			`${typeof order.legacyId === "number" ? order.legacyId : String(order._id)}-${Math.floor(orderDate(order).getTime() / 1000)}`
		)
		.digest("hex");

/**
 * A gem withdrawal the player may still cancel (#209): waiting in the staff
 * queue, not closed by staff and never handed to the trade bot (any `payout`
 * means staff approved it for the bot). Also the cancel's conditional update.
 */
export const CANCELLABLE_WITHDRAWAL = {
	handledById: null,
	payout: null,
	status: "pending",
	type: "Withdraw Gems",
} as const;

export const isCancellable = (o: ExchangeOrderLean): boolean =>
	o.type === CANCELLABLE_WITHDRAWAL.type &&
	o.status === CANCELLABLE_WITHDRAWAL.status &&
	!o.payout &&
	!o.handledById;

/** How the note of a trade with the bot starts; what was given follows. */
export const BOT_TRADE_NOTE = "Trade bot: ";

export const serializeOrder = (o: ExchangeOrderLean) => ({
	amount: o.amount,
	/** The player may cancel it now (POST /exchange/orders/:id/cancel). */
	cancellable: isCancellable(o),
	date: orderDate(o).toISOString(),
	/** Withdrawals of picked TF2 items only: how far the delivery is. */
	delivery: itemDelivery(o),
	gemsSpent: o.gemsSpent ?? 0,
	/** Trades with the bot only: what the player gave ("1 key"). */
	given: o.note?.startsWith(BOT_TRADE_NOTE)
		? o.note.slice(BOT_TRADE_NOTE.length)
		: "",
	/** When it was delivered, failed, given back or cancelled; else null. */
	handledAt: isoOrNull(o.handledAt),
	id: String(o._id),
	invoice: typeof o.legacyId === "number" ? o.legacyId : null,
	/** The picked TF2 items; empty on every other order. */
	items: serializeOrderItems(o),
	/** Metal orders only: the refined metal stated, and why a closed one was closed. */
	metalRefined: o.metalRefined ?? 0,
	note: o.metalRefined ? (o.note ?? "") : "",
	priceCents: o.priceCents ?? 0,
	status: o.status,
	txHash: txHash(o),
	type: o.type,
});
export type SerializedOrder = ReturnType<typeof serializeOrder>;

export function assertAmount(n: number) {
	if (!Number.isSafeInteger(n) || n <= 0 || n > MAX_EXCHANGE_AMOUNT) {
		throw new CommerceError(
			400,
			"INVALID_AMOUNT",
			`Amount must be between 1 and ${MAX_EXCHANGE_AMOUNT.toLocaleString("en-US")}`
		);
	}
}

export interface OrderRequest {
	/** Idempotency-Key of the request (unique per user on ExchangeOrder). */
	key: string;
	/** What the stored order must look like for the key to be a replay. */
	matches: (o: ExchangeOrderLean) => boolean;
}

/** Stored order for this key, or null; a different request under it → 422. */
async function findOrderReplay(
	userId: Id,
	req: OrderRequest
): Promise<ExchangeOrderLean | null> {
	const existing = await ExchangeOrderModel.findOne({
		idempotencyKey: req.key,
		userId,
	}).lean<ExchangeOrderLean>();
	if (existing && !req.matches(existing)) {
		throw new CommerceError(
			422,
			"IDEMPOTENCY_KEY_REUSED",
			"This request id was already used for a different order"
		);
	}
	return existing;
}

/**
 * Create an order once per (user, key). A stored order is replayed *before*
 * any validation (stock, trade URL, balance), and a concurrent duplicate that
 * loses the unique-index race gets the winner's order.
 */
export async function orderOnce<T>(
	userId: Id,
	req: OrderRequest,
	run: () => Promise<T>,
	replay: (o: ExchangeOrderLean) => T | Promise<T>
): Promise<T> {
	const stored = await findOrderReplay(userId, req);
	if (stored) {
		return await replay(stored);
	}
	try {
		return await run();
	} catch (error) {
		if (isDuplicateKey(error)) {
			const raced = await findOrderReplay(userId, req);
			if (raced) {
				return await replay(raced);
			}
		}
		throw error;
	}
}

/* ---------------------------------- sell ---------------------------------- */

/**
 * sell.php / gems.php "Convert Gems": 1 gem → $0.30 credits, instant. The one
 * way gems become credits: the button calls it, and so does the automatic
 * exchange (./auto-exchange-run), inside its own transaction (`session`).
 */
export function sellGems(
	userId: Id,
	gems: number,
	idempotencyKey: string,
	session?: ClientSession
) {
	return orderOnce(
		userId,
		{
			key: idempotencyKey,
			matches: (o) => o.type === "Sell Gems" && o.amount === gems,
		},
		() =>
			withTransaction(
				async (tx) => {
					const profile = await getProfileByUserId(userId, tx);
					const [order] = await ExchangeOrderModel.create(
						[
							{
								amount: gems,
								gemsSpent: gems,
								idempotencyKey,
								status: "delivered",
								steamId: profile.steamId,
								type: "Sell Gems",
								userId,
							},
						],
						{ session: tx }
					);
					if (!order) {
						throw new Error("order insert failed");
					}
					const balances = await applyDeltas(
						userId,
						{ credits: gems * SELL_GEM_CREDIT_CENTS, gems: -gems },
						{
							reason: "exchange.sell",
							ref: { id: order._id, type: "ExchangeOrder" },
							session: tx,
						}
					);
					return {
						balances: balances as Balances | null,
						creditsCents: gems * SELL_GEM_CREDIT_CENTS,
						order: serializeOrder(order.toObject()),
						replayed: false,
					};
				},
				session ? { session } : {}
			),
		(o) => ({
			balances: null,
			creditsCents: o.amount * SELL_GEM_CREDIT_CENTS,
			order: serializeOrder(o),
			replayed: true,
		})
	);
}

/* -------------------------------- withdraw -------------------------------- */

/**
 * withdraw.php / gems.php "Buy TF2 Metal": 1,000 gems → 1 refined, queued for
 * manual delivery via Steam trade offer. Requires a trade URL and everything in
 * ./withdrawal-rules (level, playtime, no bans, daily limit). Reserves stock
 * (legacy never reserved it) and debits gems atomically. Amount stored in scrap.
 */
export function withdrawGems(
	userId: Id,
	refined: number,
	idempotencyKey: string
) {
	const gemsCost = refined * WITHDRAW_GEMS_PER_REFINED;
	return orderOnce(
		userId,
		{
			key: idempotencyKey,
			matches: (o) =>
				o.type === "Withdraw Gems" &&
				!isItemOrder(o) &&
				o.amount === refined * SCRAP_PER_REFINED,
		},
		async () => {
			assertAmount(refined);
			// May ask Steam, so before the transaction.
			const steamBans = await readSteamBans(userId);
			const placed = await withTransaction(async (session) => {
				const profile = await getProfileByUserId(userId, session);
				// First: without a Steam account no trade URL could be right.
				await assertMayWithdraw(
					{ gems: gemsCost, refined, userId },
					steamBans,
					session
				);
				assertTradeUrl(profile);
				const stock = await StockModel.findOneAndUpdate(
					{ quantity: { $gte: refined }, type: "refined" },
					{ $inc: { quantity: -refined } },
					{ session }
				);
				if (!stock) {
					throw new CommerceError(
						409,
						"OUT_OF_STOCK",
						"Not enough refined metal in stock"
					);
				}
				const [order] = await ExchangeOrderModel.create(
					[
						{
							amount: refined * SCRAP_PER_REFINED,
							gemsSpent: gemsCost,
							// The debit below takes them all from there, or undoes the order.
							gemsWithdrawable: gemsCost,
							idempotencyKey,
							status: "pending",
							steamId: profile.steamId,
							stockReserved: refined,
							type: "Withdraw Gems",
							userId,
						},
					],
					{ session }
				);
				if (!order) {
					throw new Error("order insert failed");
				}
				const gems = await debit(userId, "gems", gemsCost, {
					reason: "exchange.withdraw",
					ref: { id: order._id, type: "ExchangeOrder" },
					session,
				});
				return {
					gems: gems as number | null,
					order: serializeOrder(order.toObject()),
					replayed: false,
				};
			});
			// Committed: staff deliver it or hand it to the bot (#186).
			alertExchangeOrder(placed.order);
			return placed;
		},
		(o) => ({ gems: null, order: serializeOrder(o), replayed: true })
	);
}

/**
 * POST /exchange/withdraw. New orders for metal sent by hand are paused (#524)
 * until withdrawals check where the gems came from: only an order that is
 * already stored is repeated, everything else is refused before gems move.
 * Orders in the queue go on as before (staff, the player's cancel).
 */
export async function requestMetalWithdrawal(
	userId: Id,
	refined: number,
	idempotencyKey: string
) {
	const stored = await ExchangeOrderModel.exists({ idempotencyKey, userId });
	if (!stored) {
		throw new CommerceError(
			503,
			"WITHDRAWALS_PAUSED",
			"Withdrawals open later. Nothing was charged."
		);
	}
	return await withdrawGems(userId, refined, idempotencyKey);
}

/* --------------------------------- reads ---------------------------------- */

/** Exchange dashboard (external/exchange index.php). */
export async function exchangeOverview(userId: Id) {
	const uid = new mongoose.Types.ObjectId(String(userId));
	const [profile, stats, recent, stock, queue, parts] = await Promise.all([
		getProfileByUserId(userId),
		ExchangeOrderModel.aggregate<{ count: number; last: Date | null }>([
			{ $match: { userId: uid } },
			{ $group: { _id: null, count: { $sum: 1 }, last: { $max: "$date" } } },
		]),
		ExchangeOrderModel.find({ userId })
			.sort(sortBy(["date", -1], ["_id", -1]))
			.limit(4)
			.lean<ExchangeOrderLean[]>(),
		getStock(),
		ExchangeOrderModel.countDocuments({ status: "pending" }),
		withdrawableGemsOf([uid]),
	]);
	return {
		hasTradeUrl: hasOwnTradeUrl(profile),
		lastActivity: stats[0]?.last ? stats[0].last.toISOString() : null,
		pendingQueue: queue,
		recent: recent.map(serializeOrder),
		stock,
		transactions: stats[0]?.count ?? 0,
		wallets: {
			credits: profile.credits ?? 0,
			gems: profile.gems ?? 0,
			/** The part of `gems` that can be withdrawn as TF2 items. */
			gemsWithdrawable: parts.get(String(uid)) ?? 0,
			luckycoins: profile.luckycoins ?? 0,
			xp: profile.score ?? 0,
		},
	};
}

/**
 * history.php / history_pending.php / gems.php orders tab.
 * view: "history" (status ≠ pending), "pending", "all".
 */
export async function orderHistory(
	userId: Id,
	view: "history" | "pending" | "all",
	page: number,
	limit: number,
	q = ""
) {
	const open: ExchangeOrderStatus[] = [
		"pending",
		"awaiting_payment",
		"awaiting_trade",
	];
	const words = searchWords(q);
	const filter: Record<string, unknown> = {
		userId,
		...orderWordsFilter(words),
	};
	if (view === "pending") {
		filter.status = { $in: open };
	} else if (view === "history") {
		filter.status = { $nin: open };
	}
	const [items, total, pendingCount] = await underSearchCap(words, () =>
		Promise.all([
			ExchangeOrderModel.find(filter)
				.sort(sortBy(["date", -1], ["_id", -1]))
				.skip((page - 1) * limit)
				.limit(limit)
				.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
				.lean<ExchangeOrderLean[]>(),
			ExchangeOrderModel.countDocuments(filter).maxTimeMS(
				LIST_SEARCH_MAX_TIME_MS
			),
			ExchangeOrderModel.countDocuments({
				status: { $in: open },
				userId,
			}),
		])
	);
	return {
		...pageResult(items.map(serializeOrder), total, { limit, page }),
		pendingCount,
	};
}

export async function getStock() {
	const rows = await StockModel.find({}).lean<
		{ priceCents: number; quantity: number; type: StockType }[]
	>();
	const by = new Map(rows.map((r) => [r.type, r]));
	return {
		key: {
			priceCents: by.get("key")?.priceCents ?? 0,
			quantity: by.get("key")?.quantity ?? 0,
		},
		refined: {
			priceCents: by.get("refined")?.priceCents ?? 0,
			quantity: by.get("refined")?.quantity ?? 0,
		},
	};
}
