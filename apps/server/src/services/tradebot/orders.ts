// Orders paid by trade offer, the player's side: create, read, cancel and
// expire. The bot's side is bot-orders.ts, the payment itself fulfil.ts. No
// HTTP/env here — see routes/tradebot.ts.

import type { BotOrderRequest } from "@hype/contracts/bot-exchange";
import {
	KeyPaymentModel,
	KeyPaymentOrderModel,
	type KeyPaymentOrderStatus,
	PLUS_LIFETIME,
} from "@hype/db";
import { isSteamId64 } from "@hype/db/lib/steamid";

import { isDuplicateKey } from "../commerce/errors";
import { assertTradeUrl } from "../commerce/trade-url";
import { getProfileByUserId } from "../commerce/users";
import { isFlagEnabledFresh } from "../core/flags";
import { botStatus } from "./bot-status";
import { generateOrderCode } from "./code";
import { ORDER_GRACE_MS, STUCK_AFTER_MS, type TradebotConfig } from "./config";
import { TradebotError, wrapError } from "./errors";
import { type OrderTerms, sameTerms, termsFor } from "./products";
import {
	type Id,
	type OrderLean,
	type SerializedKeyOrder,
	serializeOrder,
	TRADE_ROLLED_BACK,
} from "./records";
import {
	assertNoTradeHold,
	holdOnOrder,
	tradeHoldFor,
	tradeTokenOf,
} from "./trade-hold";

export type CreateOrderInput = BotOrderRequest & {
	idempotencyKey?: string | undefined;
};

const keyPatternOf = (error: unknown): Record<string, unknown> =>
	(error as { keyPattern?: Record<string, unknown> }).keyPattern ?? {};

/** Mark this user's (or everyone's) stale pending orders expired. */
export async function expireStaleOrders(
	now = new Date(),
	userId?: Id
): Promise<number> {
	const res = await KeyPaymentOrderModel.updateMany(
		{
			expiresAt: { $lt: new Date(now.getTime() - ORDER_GRACE_MS) },
			status: "pending",
			...(userId ? { userId } : {}),
		},
		{ $set: { status: "expired" }, $unset: { open: "" } }
	);
	return res.modifiedCount;
}

/** Accepted orders that have been waiting longer than STUCK_AFTER_MS (job → warning). */
export function countStuckOrders(now = new Date()): Promise<number> {
	return KeyPaymentOrderModel.countDocuments({
		acceptedAt: { $lt: new Date(now.getTime() - STUCK_AFTER_MS) },
		status: "accepted",
	});
}

function assertEnabled(config: TradebotConfig): void {
	if (!config.enabled) {
		throw new TradebotError(
			503,
			"TRADEBOT_DISABLED",
			"Trading with the bot is currently unavailable"
		);
	}
}

const findReplay = (userId: Id, idempotencyKey: string | undefined) =>
	idempotencyKey
		? KeyPaymentOrderModel.findOne({ idempotencyKey, userId }).lean<OrderLean>()
		: Promise.resolve(null);

/** A replayed Idempotency-Key must describe the same request. */
function sameRequest(order: OrderLean, request: BotOrderRequest): OrderLean {
	if (!sameTerms(order, request)) {
		throw new TradebotError(
			422,
			"IDEMPOTENCY_KEY_REUSED",
			"This Idempotency-Key was used for a different order"
		);
	}
	return order;
}

/** Insert a new order, retrying on (astronomically unlikely) code collisions. */
async function insertOrder(
	doc: Record<string, unknown>,
	userId: Id,
	input: CreateOrderInput
): Promise<{ created: boolean; order: OrderLean }> {
	for (let attempt = 0; attempt < 5; attempt += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: retry on code collision
			const created = await KeyPaymentOrderModel.create({
				...doc,
				code: generateOrderCode(),
			});
			return { created: true, order: created.toObject() as OrderLean };
		} catch (error) {
			if (!isDuplicateKey(error)) {
				throw error;
			}
			// A concurrent request with the same key won: MongoDB may report the
			// open-order index first, so look for the replay whatever the index.
			const replay = await findReplay(userId, input.idempotencyKey);
			if (replay) {
				return { created: false, order: sameRequest(replay, input) };
			}
			if (!("code" in keyPatternOf(error))) {
				throw wrapError(
					error,
					409,
					"ORDER_OPEN",
					"You already have an open order"
				);
			}
			// code collision → retry with a new code
		}
	}
	throw new TradebotError(503, "CODE_EXHAUSTED", "Please try again");
}

/**
 * SteamIDs/users whose earlier payment Steam rolled back or reversed (by
 * trade status or by offer state, #1253) may not trade with the bot again.
 */
const blockedFromKeys = (userId: Id, steamId: string) =>
	KeyPaymentModel.exists({
		$and: [
			{ $or: [{ userId }, { steamId }] },
			{
				$or: [
					{ tradeStatus: { $in: [...TRADE_ROLLED_BACK] } },
					{ "refund.reason": "STEAM_ROLLBACK" },
				],
			},
		],
	});

/**
 * Staff can pause new orders (`botOrders` in /admin/flags). Read past the
 * cache, so the pause works at once. Only createOrder asks: an order made
 * before the pause goes on as usual.
 */
async function assertTakingOrders(): Promise<void> {
	if (!(await isFlagEnabledFresh("botOrders"))) {
		throw new TradebotError(
			503,
			"BOT_ORDERS_PAUSED",
			"Trades are paused right now. Please don't send any items to the bot, and try again later."
		);
	}
}

export async function createOrder(
	userId: Id,
	input: CreateOrderInput,
	config: TradebotConfig,
	now = new Date()
): Promise<{ created: boolean; order: SerializedKeyOrder }> {
	assertEnabled(config);
	const terms: OrderTerms = await termsFor(input, config);
	const profile = await getProfileByUserId(userId);
	if (!isSteamId64(profile.steamId)) {
		throw new TradebotError(
			400,
			"NO_STEAM_ACCOUNT",
			"Your account has no linked Steam account"
		);
	}
	await expireStaleOrders(now, userId);
	const replay = await findReplay(userId, input.idempotencyKey);
	if (replay) {
		return {
			created: false,
			order: serializeOrder(sameRequest(replay, input), config),
		};
	}
	await assertTakingOrders();
	if (
		terms.product === "plus" &&
		profile.plusUntil &&
		profile.plusUntil >= PLUS_LIFETIME
	) {
		throw new TradebotError(
			409,
			"PLUS_LIFETIME",
			"You already have lifetime Titan+"
		);
	}
	if (await blockedFromKeys(userId, profile.steamId)) {
		throw new TradebotError(
			403,
			"KEY_PAYMENTS_BLOCKED",
			"Trading with the bot is not available for this account. Contact support."
		);
	}
	const bot = await botStatus(config, now);
	if (!bot.online) {
		throw new TradebotError(
			503,
			"BOT_OFFLINE",
			"The trade bot is offline right now. Please try again later."
		);
	}
	const open = await KeyPaymentOrderModel.findOne({
		open: true,
		userId,
	}).lean<OrderLean>();
	if (open) {
		// A concurrent request with the same key inserted it a moment ago: replay it.
		if (input.idempotencyKey && open.idempotencyKey === input.idempotencyKey) {
			return {
				created: false,
				order: serializeOrder(sameRequest(open, input), config),
			};
		}
		throw new TradebotError(
			409,
			"ORDER_OPEN",
			"You already have an open order",
			{ details: { orderId: String(open._id) } }
		);
	}
	assertTradeUrl(profile);
	// Steam would hold the trade: refuse with the days (the bot checks again on every offer).
	const hold = await tradeHoldFor(userId, config);
	assertNoTradeHold(hold);
	// Without a trade link that lets the bot send, the player uses the code.
	const wantsOffer =
		input.way !== "self" &&
		bot.sendsOffers &&
		tradeTokenOf(profile.tradeUrl ?? "", profile.steamId) !== null;
	// Again: asking Steam takes a while, and staff may have paused meanwhile.
	await assertTakingOrders();
	const result = await insertOrder(
		{
			...terms,
			...(wantsOffer ? { botOffer: { state: "wanted" } } : {}),
			botSteamId: config.botSteamId,
			expiresAt: new Date(now.getTime() + config.orderTtlMs),
			idempotencyKey: input.idempotencyKey,
			keysPerMonth: config.keysPerMonth,
			open: true,
			status: "pending",
			steamId: profile.steamId,
			tradeHold: holdOnOrder(hold),
			userId,
			...(input.way ? { way: input.way } : {}),
		},
		userId,
		input
	);
	return {
		created: result.created,
		order: serializeOrder(result.order, config),
	};
}

/** The user's open order, or the last one closed in the past 15 minutes (result screen). */
export async function getCurrentOrder(
	userId: Id,
	config: TradebotConfig,
	now = new Date()
): Promise<SerializedKeyOrder | null> {
	await expireStaleOrders(now, userId);
	const open = await KeyPaymentOrderModel.findOne({
		open: true,
		userId,
	}).lean<OrderLean>();
	if (open) {
		return serializeOrder(open, config, now.getTime());
	}
	const recent = await KeyPaymentOrderModel.findOne({
		updatedAt: { $gte: new Date(now.getTime() - 15 * 60_000) },
		userId,
	})
		.sort({ updatedAt: -1 })
		.lean<OrderLean>();
	return recent ? serializeOrder(recent, config, now.getTime()) : null;
}

/** Cancelled already: the same answer, so a repeated call reads as done. */
export async function cancelOrder(
	userId: Id,
	orderId: string,
	config: TradebotConfig,
	now = new Date()
): Promise<SerializedKeyOrder> {
	const order = await KeyPaymentOrderModel.findOneAndUpdate(
		{ _id: orderId, status: "pending", userId },
		{ $set: { cancelledAt: now, status: "cancelled" }, $unset: { open: "" } },
		{ returnDocument: "after" }
	).lean<OrderLean>();
	if (order) {
		return serializeOrder(order, config);
	}
	const existing = await KeyPaymentOrderModel.findOne({
		_id: orderId,
		userId,
	}).lean<OrderLean>();
	if (!existing) {
		throw new TradebotError(404, "ORDER_NOT_FOUND", "Order not found");
	}
	if (existing.status === "cancelled") {
		return serializeOrder(existing, config);
	}
	const busy: Partial<Record<KeyPaymentOrderStatus, string>> = {
		accepted: "Your trade is being processed and can no longer be cancelled",
		held: "Your trade offer is on hold for review and can no longer be cancelled",
	};
	throw new TradebotError(
		409,
		"ORDER_NOT_CANCELLABLE",
		busy[existing.status] ?? "This order is already closed"
	);
}
