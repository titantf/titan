// Gems exchange (gems.php + external/exchange/*): sell gems for credits,
// withdraw gems as TF2 refined metal (manual delivery queue), history and
// stock. Staff tools live in ./exchange-admin, real-money TF2 orders in
// ./exchange-tf2.
import { createHash } from "node:crypto";

import {
	ExchangeOrderModel,
	type ExchangeOrderStatus,
	type ExchangeOrderType,
	mongoose,
	StockModel,
	type StockType,
} from "@hype/db";
import { createdAtOf } from "@hype/db/lib/created-at";
import { pageResult } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";
import { applyDeltas, type Balances, debit } from "@hype/db/lib/wallet";
import { isFlagEnabled } from "../core/flags";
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
import { orderWordsFilter } from "./order-search";
import { sortBy } from "./sort";
import type { ObjectId } from "./types";
import { getProfileByUserId } from "./users";

type Id = string | ObjectId;

export interface ExchangeOrderLean {
	_id: ObjectId;
	amount: number;
	/** Absent on a legacy row whose date was NULL: see `orderDate`. */
	date?: Date | null;
	gemsSpent?: number;
	legacyId?: unknown;
	/** Metal orders (./metal-orders): refined metal the player stated. */
	metalRefined?: number;
	note?: string;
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

export const serializeOrder = (o: ExchangeOrderLean) => ({
	amount: o.amount,
	date: orderDate(o).toISOString(),
	gemsSpent: o.gemsSpent ?? 0,
	id: String(o._id),
	invoice: typeof o.legacyId === "number" ? o.legacyId : null,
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

/** sell.php / gems.php "Convert Gems": 1 gem → $0.30 credits, instant. */
export function sellGems(userId: Id, gems: number, idempotencyKey: string) {
	return orderOnce(
		userId,
		{
			key: idempotencyKey,
			matches: (o) => o.type === "Sell Gems" && o.amount === gems,
		},
		() =>
			withTransaction(async (session) => {
				const profile = await getProfileByUserId(userId, session);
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
					{ session }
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
						session,
					}
				);
				return {
					balances: balances as Balances | null,
					creditsCents: gems * SELL_GEM_CREDIT_CENTS,
					order: serializeOrder(order.toObject()),
					replayed: false,
				};
			}),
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
 * Staff pause new withdrawals with the `exchangeWithdrawals` feature flag
 * (/admin/flags). Only new orders are refused: a replay of a placed order
 * still answers, and pending orders stay in the staff queue.
 */
async function assertWithdrawalsOpen(): Promise<void> {
	if (!(await isFlagEnabled("exchangeWithdrawals"))) {
		throw new CommerceError(
			403,
			"WITHDRAWALS_PAUSED",
			"Metal withdrawals are not available. Orders you already placed are still delivered."
		);
	}
}

/**
 * withdraw.php / gems.php "Buy TF2 Metal": 1,000 gems → 1 refined, queued for
 * manual delivery via Steam trade offer. Requires a trade URL. Reserves stock
 * (legacy never reserved it) and debits gems atomically. Amount stored in scrap.
 * Refused with 403 WITHDRAWALS_PAUSED while staff have withdrawals paused.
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
				o.type === "Withdraw Gems" && o.amount === refined * SCRAP_PER_REFINED,
		},
		async () => {
			await assertWithdrawalsOpen();
			return withTransaction(async (session) => {
				assertAmount(refined);
				const profile = await getProfileByUserId(userId, session);
				if (!profile.tradeUrl) {
					throw new CommerceError(
						400,
						"TRADE_URL_REQUIRED",
						"Set your Steam trade offer URL in settings first"
					);
				}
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
		},
		(o) => ({ gems: null, order: serializeOrder(o), replayed: true })
	);
}

/* --------------------------------- reads ---------------------------------- */

/** Exchange dashboard (external/exchange index.php). */
export async function exchangeOverview(userId: Id) {
	const uid = new mongoose.Types.ObjectId(String(userId));
	const [profile, stats, recent, stock, queue] = await Promise.all([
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
	]);
	return {
		hasTradeUrl: Boolean(profile.tradeUrl),
		lastActivity: stats[0]?.last ? stats[0].last.toISOString() : null,
		pendingQueue: queue,
		recent: recent.map(serializeOrder),
		stock,
		transactions: stats[0]?.count ?? 0,
		wallets: {
			credits: profile.credits ?? 0,
			gems: profile.gems ?? 0,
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
	const open = ["pending", "awaiting_payment", "awaiting_trade"];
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
				status: { $in: ["pending", "awaiting_trade"] },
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
