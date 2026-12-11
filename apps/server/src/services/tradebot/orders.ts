// Titan+ paid with TF2 keys: order lifecycle, bot matching/claiming, the
// idempotent fulfilment (Titan+ grant through the commerce grant function),
// post-fulfil trade verification (Steam rollbacks), the bot heartbeat/lease
// and admin tools. No HTTP/env here — see routes/tradebot.ts.
import type { KeyPaymentOrderStatus, KeyTradeOfferState } from "@hype/db";
import {
	DonationModel,
	KeyPaymentModel,
	KeyPaymentOrderModel,
	KeyTradeOfferModel,
	mongoose,
	PaymentOrderModel,
	PLUS_LIFETIME,
	PLUS_MONTH_MS,
	TradeBotHeartbeatModel,
} from "@hype/db";
import { isSteamId64 } from "@hype/db/lib/steamid";
import { withTransaction } from "@hype/db/lib/tx";

import { isDuplicateKey } from "../commerce/errors";
import { shortenPlus } from "../commerce/plus";
import { grantPlusPurchase } from "../commerce/polar";
import type { ClientSession, ObjectId } from "../commerce/types";
import { getProfileByUserId, notify } from "../commerce/users";
import { generateOrderCode, isOrderCode } from "./code";
import type { TradebotConfig } from "./config";
import {
	LEASE_TTL_MS,
	ORDER_GRACE_MS,
	priceInKeys,
	STUCK_AFTER_MS,
} from "./config";
import { TradebotError, wrapError } from "./errors";

type Id = string | ObjectId;

/** Tradebot decline reason codes (sent by the bot) → user-facing text. */
export const DECLINE_MESSAGES: Record<string, string> = {
	ADMIN_FAILED: "Staff closed this order.",
	CONFIRMATION_REQUIRED:
		"Steam asked the bot for a mobile confirmation, which it never gives. The offer was cancelled; send a new one.",
	DESCRIPTIONS_UNAVAILABLE:
		"Steam could not show the items in your offer for a long time. Send a new offer.",
	ESCROW:
		"Your account has a trade hold (Steam Guard Mobile Authenticator required for instant trades).",
	GIVES_ITEMS: "The offer asked for items from the bot. Send keys only.",
	INVALID_ITEM:
		"The offer contained items other than craftable Mann Co. Supply Crate Keys.",
	MISSING_CODE: "The trade offer message did not contain your order code.",
	NO_ITEMS: "The offer contained no keys.",
	NOT_TRADABLE: "One or more keys in the offer are not tradable.",
	ORDER_ALREADY_PAID:
		"This order was already paid. Create a new order to buy more Titan Plus.",
	ORDER_CANCELLED:
		"This order was cancelled. Create a new order and use its code.",
	ORDER_EXPIRED: "Your key payment order had expired.",
	ORDER_HELD:
		"Another offer for this order is already on hold for manual review. Do not send more offers.",
	ORDER_NOT_FOUND: "No open key payment order matched the code in the offer.",
	ORDER_NOT_PENDING:
		"Your order was already being processed with another offer.",
	PARTNER_MISMATCH: "The order code belongs to a different Steam account.",
	REAL_TIME_TRADE: "Real-time trades are not accepted. Send a trade offer.",
	STEAM_FAILED:
		"The trade was cancelled or failed on Steam, so your keys were not taken.",
	WRONG_COUNT: "The offer did not contain exactly the required number of keys.",
};

export const declineMessage = (reason: string): string =>
	DECLINE_MESSAGES[reason] ?? "Your trade offer was declined.";

/**
 * ETradeStatus values meaning the items went back (failed after accept,
 * Steam Support rollback, escrow rollback). Mirrored in apps/trade-bot.
 */
export const TRADE_STATUS_COMPLETE = 3;
export const TRADE_ROLLED_BACK = new Set([4, 5, 6, 7, 8, 9, 11]);
/** Fulfilled bot payments are re-checked (daily) for this long. */
export const VERIFY_WINDOW_MS = 30 * 86_400_000;
export const VERIFY_EVERY_MS = 86_400_000;

type DeclineKind = "declined" | "held" | "released";

/* ------------------------------- serializers ------------------------------ */

export interface OrderLean {
	_id: ObjectId;
	acceptedAt?: Date | null;
	bonusMonth?: boolean | null;
	botSteamId?: string;
	cancelledAt?: Date | null;
	code: string;
	createdAt: Date;
	expiresAt: Date;
	failureReason?: string | null;
	fulfilledAt?: Date | null;
	idempotencyKey?: string | null;
	keysPerMonth?: number;
	keysRequired: number;
	lastDecline?: {
		at?: Date;
		kind?: string;
		reason?: string;
		tradeOfferId?: string;
	} | null;
	months: number;
	plusUntil?: Date | null;
	refundedAt?: Date | null;
	status: KeyPaymentOrderStatus;
	steamId: string;
	tradeOfferId?: string | null;
	updatedAt: Date;
	userId: ObjectId;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

const isStuck = (o: OrderLean, now: number): boolean =>
	o.status === "accepted" &&
	Boolean(o.acceptedAt) &&
	now - (o.acceptedAt as Date).getTime() > STUCK_AFTER_MS;

export function serializeOrder(
	o: OrderLean,
	config: TradebotConfig,
	now = Date.now()
) {
	return {
		acceptedAt: iso(o.acceptedAt),
		bonusMonth: o.bonusMonth === true,
		// Always the current bot: after a rotation the old account must never be shown next to the new trade link.
		botSteamId: config.botSteamId,
		code: o.code,
		createdAt: o.createdAt.toISOString(),
		expiresAt: o.expiresAt.toISOString(),
		failureReason: o.failureReason ?? null,
		fulfilledAt: iso(o.fulfilledAt),
		id: String(o._id),
		keysRequired: o.keysRequired,
		lastDecline: o.lastDecline?.reason
			? {
					at: iso(o.lastDecline.at),
					code: o.lastDecline.reason,
					kind: (o.lastDecline.kind ?? "declined") as DeclineKind,
					message: declineMessage(o.lastDecline.reason),
				}
			: null,
		months: o.months,
		plusUntil: iso(o.plusUntil),
		refundedAt: iso(o.refundedAt),
		status: o.status,
		stuck: isStuck(o, now),
		tradeOfferId: o.tradeOfferId ?? null,
		tradeUrl: config.tradeUrl,
	};
}
export type SerializedKeyOrder = ReturnType<typeof serializeOrder>;

/* ------------------------------ heartbeat/lease --------------------------- */

export interface HeartbeatInput {
	healthy: boolean;
	instanceId: string;
	inventoryKeys?: number | null | undefined;
	paused: boolean;
}

/**
 * Bot heartbeat + single-instance lease: only the instance holding the lease
 * (renewed within LEASE_TTL_MS) may heartbeat; another instance gets 409.
 */
export async function recordHeartbeat(
	input: HeartbeatInput,
	now = new Date()
): Promise<{ leaseTtlMs: number }> {
	try {
		await TradeBotHeartbeatModel.updateOne(
			{
				_id: "bot",
				$or: [
					{ instanceId: input.instanceId },
					{ at: { $lt: new Date(now.getTime() - LEASE_TTL_MS) } },
				],
			},
			{
				$set: {
					at: now,
					healthy: input.healthy,
					instanceId: input.instanceId,
					inventoryKeys: input.inventoryKeys ?? null,
					paused: input.paused,
				},
			},
			{ upsert: true }
		);
	} catch (error) {
		if (isDuplicateKey(error)) {
			throw wrapError(
				error,
				409,
				"LEASE_HELD",
				"Another trade bot instance holds the lease"
			);
		}
		throw error;
	}
	return { leaseTtlMs: LEASE_TTL_MS };
}

/** Graceful shutdown: give the lease up so a replacement can start at once. */
export async function releaseLease(instanceId: string): Promise<void> {
	await TradeBotHeartbeatModel.updateOne(
		{ _id: "bot", instanceId },
		{ $set: { at: new Date(0), healthy: false } }
	);
}

/** A bot is alive (recent heartbeat) and not paused. */
export async function botOnline(
	config: TradebotConfig,
	now = new Date()
): Promise<boolean> {
	if (config.heartbeatMaxAgeMs === null) {
		return true;
	}
	const hb = await TradeBotHeartbeatModel.findById("bot").lean<{
		at: Date;
		paused?: boolean;
	}>();
	return Boolean(
		hb &&
			!hb.paused &&
			hb.at.getTime() > now.getTime() - config.heartbeatMaxAgeMs
	);
}

/* ------------------------------- user flow -------------------------------- */

export interface CreateOrderInput {
	idempotencyKey?: string | undefined;
	months: number;
}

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

function assertCreatable(months: number, config: TradebotConfig): void {
	if (!config.enabled) {
		throw new TradebotError(
			503,
			"TRADEBOT_DISABLED",
			"Paying with keys is currently unavailable"
		);
	}
	if (!Number.isInteger(months) || months < 1 || months > config.maxMonths) {
		throw new TradebotError(
			400,
			"INVALID_MONTHS",
			`Choose between 1 and ${config.maxMonths} months`
		);
	}
}

const findReplay = (userId: Id, idempotencyKey: string | undefined) =>
	idempotencyKey
		? KeyPaymentOrderModel.findOne({ idempotencyKey, userId }).lean<OrderLean>()
		: Promise.resolve(null);

/** A replayed Idempotency-Key must describe the same request. */
function sameRequest(order: OrderLean, months: number): OrderLean {
	if (order.months !== months) {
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
	doc: Record<string, unknown> & { months: number },
	userId: Id,
	idempotencyKey: string | undefined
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
			const replay = await findReplay(userId, idempotencyKey);
			if (replay) {
				return { created: false, order: sameRequest(replay, doc.months) };
			}
			if (!("code" in keyPatternOf(error))) {
				throw wrapError(
					error,
					409,
					"ORDER_OPEN",
					"You already have an open key payment order"
				);
			}
			// code collision → retry with a new code
		}
	}
	throw new TradebotError(503, "CODE_EXHAUSTED", "Please try again");
}

/** SteamIDs/users whose earlier key payment was reversed on Steam may not pay with keys again. */
const blockedFromKeys = (userId: Id, steamId: string) =>
	KeyPaymentModel.exists({
		$or: [{ userId }, { steamId }],
		tradeStatus: { $in: [...TRADE_ROLLED_BACK] },
	});

export async function createOrder(
	userId: Id,
	input: CreateOrderInput,
	config: TradebotConfig,
	now = new Date()
): Promise<{ created: boolean; order: SerializedKeyOrder }> {
	const { months } = input;
	assertCreatable(months, config);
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
			order: serializeOrder(sameRequest(replay, months), config),
		};
	}
	if (profile.plusUntil && profile.plusUntil >= PLUS_LIFETIME) {
		throw new TradebotError(
			409,
			"PLUS_LIFETIME",
			"You already have lifetime Titan Plus"
		);
	}
	if (await blockedFromKeys(userId, profile.steamId)) {
		throw new TradebotError(
			403,
			"KEY_PAYMENTS_BLOCKED",
			"Key payments are not available for this account. Contact support."
		);
	}
	if (!(await botOnline(config, now))) {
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
				order: serializeOrder(sameRequest(open, months), config),
			};
		}
		throw new TradebotError(
			409,
			"ORDER_OPEN",
			"You already have an open key payment order",
			{ details: { orderId: String(open._id) } }
		);
	}
	const result = await insertOrder(
		{
			botSteamId: config.botSteamId,
			expiresAt: new Date(now.getTime() + config.orderTtlMs),
			idempotencyKey: input.idempotencyKey,
			keysPerMonth: config.keysPerMonth,
			keysRequired: priceInKeys(months, config),
			months,
			open: true,
			status: "pending",
			steamId: profile.steamId,
			userId,
		},
		userId,
		input.idempotencyKey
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

/* --------------------------------- bot API -------------------------------- */

export type MatchFailure =
	| "ORDER_NOT_FOUND"
	| "PARTNER_MISMATCH"
	| "ORDER_EXPIRED"
	| "ORDER_NOT_PENDING"
	| "ORDER_CANCELLED"
	| "ORDER_ALREADY_PAID"
	| "ORDER_HELD";

export type MatchResult =
	| {
			ok: true;
			order: {
				code: string;
				expiresAt: string;
				id: string;
				keysRequired: number;
				months: number;
				status: KeyPaymentOrderStatus;
				steamId: string;
				tradeOfferId: string | null;
				userId: string;
			};
	  }
	| {
			ok: false;
			/** Set when the order exists and belongs to the partner (decline feedback). */
			orderId?: string;
			reason: MatchFailure;
	  };

const CLOSED_REASON: Partial<Record<KeyPaymentOrderStatus, MatchFailure>> = {
	cancelled: "ORDER_CANCELLED",
	expired: "ORDER_EXPIRED",
	failed: "ORDER_NOT_PENDING",
	fulfilled: "ORDER_ALREADY_PAID",
	held: "ORDER_HELD",
};

/** Order for (partner, code): must be pending (or accepted by this flow), unexpired and belong to `partner`. */
export async function matchOrder(
	partner: string,
	code: string,
	now = new Date()
): Promise<MatchResult> {
	const order = await KeyPaymentOrderModel.findOne({
		code,
	}).lean<OrderLean>();
	if (!order) {
		return { ok: false, reason: "ORDER_NOT_FOUND" };
	}
	if (order.steamId !== partner) {
		// never reveal someone else's order id
		return { ok: false, reason: "PARTNER_MISMATCH" };
	}
	const orderId = String(order._id);
	const closed = CLOSED_REASON[order.status];
	if (closed) {
		return { ok: false, orderId, reason: closed };
	}
	if (
		order.status === "pending" &&
		order.expiresAt.getTime() + ORDER_GRACE_MS < now.getTime()
	) {
		return { ok: false, orderId, reason: "ORDER_EXPIRED" };
	}
	return {
		ok: true,
		order: {
			code: order.code,
			expiresAt: order.expiresAt.toISOString(),
			id: orderId,
			keysRequired: order.keysRequired,
			months: order.months,
			status: order.status,
			steamId: order.steamId,
			tradeOfferId: order.tradeOfferId ?? null,
			userId: String(order.userId),
		},
	};
}

interface OfferRecordInput {
	itemsToGive?: number | undefined;
	itemsToReceive?: number | undefined;
	orderId?: Id | null;
	partner: string;
	reason?: string;
	state: KeyTradeOfferState;
	tradeOfferId: string;
	userId?: Id | null;
}

function upsertOfferRecord(input: OfferRecordInput, session?: ClientSession) {
	return KeyTradeOfferModel.updateOne(
		{ tradeOfferId: input.tradeOfferId },
		{
			$set: {
				partnerSteamId: input.partner,
				reason: input.reason ?? "",
				state: input.state,
				...(input.orderId ? { orderId: input.orderId } : {}),
				...(input.userId ? { userId: input.userId } : {}),
				...(input.itemsToGive === undefined
					? {}
					: { itemsToGive: input.itemsToGive }),
				...(input.itemsToReceive === undefined
					? {}
					: { itemsToReceive: input.itemsToReceive }),
			},
		},
		{ session, upsert: true }
	);
}

/**
 * Reserve a pending order for a trade offer before the bot accepts it
 * (persists the processed offer id). Idempotent for the same offer.
 */
export function claimOrder(
	input: { orderId: string; partner: string; tradeOfferId: string },
	now = new Date()
) {
	return withTransaction(async (session) => {
		const processed = await KeyTradeOfferModel.findOne(
			{ tradeOfferId: input.tradeOfferId },
			"state orderId",
			{ session }
		).lean<{ orderId?: ObjectId; state: KeyTradeOfferState }>();
		if (
			processed &&
			(processed.state === "declined" ||
				processed.state === "released" ||
				processed.state === "held" ||
				(processed.orderId && String(processed.orderId) !== input.orderId))
		) {
			throw new TradebotError(
				409,
				"OFFER_ALREADY_PROCESSED",
				`Offer already ${processed.state}`
			);
		}
		let order = await KeyPaymentOrderModel.findOneAndUpdate(
			{
				_id: input.orderId,
				expiresAt: { $gt: new Date(now.getTime() - ORDER_GRACE_MS) },
				status: "pending",
				steamId: input.partner,
			},
			{
				$set: {
					acceptedAt: now,
					status: "accepted",
					tradeOfferId: input.tradeOfferId,
				},
			},
			{ returnDocument: "after", session }
		).lean<OrderLean>();
		if (!order) {
			const existing = await KeyPaymentOrderModel.findById(
				input.orderId,
				null,
				{
					session,
				}
			).lean<OrderLean>();
			if (
				existing &&
				existing.tradeOfferId === input.tradeOfferId &&
				(existing.status === "accepted" || existing.status === "fulfilled")
			) {
				order = existing; // retry of the same claim
			} else {
				throw new TradebotError(
					409,
					"ORDER_NOT_CLAIMABLE",
					"Order is not pending for this partner"
				);
			}
		}
		await upsertOfferRecord(
			{
				orderId: order._id,
				partner: input.partner,
				state: order.status === "fulfilled" ? "fulfilled" : "claimed",
				tradeOfferId: input.tradeOfferId,
				userId: order.userId,
			},
			session
		);
		return { keysRequired: order.keysRequired, status: order.status };
	});
}

/** The accepted (or held) offer did not complete on Steam: re-open (or expire) the order. */
export async function releaseOrder(
	input: { orderId: string; reason: string; tradeOfferId: string },
	now = new Date()
) {
	const result = await withTransaction(async (session) => {
		const order = await KeyPaymentOrderModel.findOne(
			{
				_id: input.orderId,
				status: { $in: ["accepted", "held"] },
				tradeOfferId: input.tradeOfferId,
			},
			null,
			{ session }
		).lean<OrderLean>();
		if (!order) {
			return null;
		}
		const stillValid =
			order.expiresAt.getTime() + ORDER_GRACE_MS > now.getTime();
		await KeyPaymentOrderModel.updateOne(
			{ _id: order._id, status: order.status },
			{
				$set: {
					lastDecline: {
						at: now,
						kind: "released",
						reason: input.reason,
						tradeOfferId: input.tradeOfferId,
					},
					status: stillValid ? "pending" : "expired",
				},
				$unset: stillValid
					? { acceptedAt: "", tradeOfferId: "" }
					: { acceptedAt: "", open: "", tradeOfferId: "" },
			},
			{ session }
		);
		await upsertOfferRecord(
			{
				orderId: order._id,
				partner: order.steamId,
				reason: input.reason,
				state: "released",
				tradeOfferId: input.tradeOfferId,
				userId: order.userId,
			},
			session
		);
		await notify(
			{
				message: `Your Titan Plus key trade did not complete: ${declineMessage(input.reason)}${stillValid ? " Your order is still open, you can send a new offer." : ""}`,
				payload: { orderId: String(order._id), reason: input.reason },
				recipientId: order.userId,
				title: "Key payment did not complete",
				type: "tradebot.released",
			},
			session
		);
		return stillValid ? "pending" : "expired";
	});
	return result === null
		? { released: false }
		: { released: true, status: result };
}

export interface DeclineInput {
	code?: string | undefined;
	itemsToGive?: number | undefined;
	itemsToReceive?: number | undefined;
	orderId?: string | undefined;
	partner: string;
	reason: string;
	state?: "declined" | "held" | undefined;
	tradeOfferId: string;
}

/**
 * The payer's order for a declined offer: by id (matched), else by the code
 * in the message, else the partner's open order (offer without a code).
 */
function resolveDeclineOrder(input: DeclineInput) {
	if (input.orderId) {
		return KeyPaymentOrderModel.findOne({
			_id: input.orderId,
			steamId: input.partner,
		}).lean<OrderLean>();
	}
	if (input.code && isOrderCode(input.code)) {
		return KeyPaymentOrderModel.findOne({
			code: input.code,
			steamId: input.partner,
		}).lean<OrderLean>();
	}
	if (input.code) {
		return Promise.resolve(null);
	}
	return KeyPaymentOrderModel.findOne({ open: true, steamId: input.partner })
		.sort({ createdAt: -1 })
		.lean<OrderLean>();
}

/** Hold the order for a held offer; null when the order is not pending (offer must be declined). */
async function holdOrder(
	order: OrderLean,
	input: DeclineInput,
	now: Date
): Promise<boolean> {
	if (order.status === "held" && order.tradeOfferId === input.tradeOfferId) {
		return true;
	}
	const held = await KeyPaymentOrderModel.findOneAndUpdate(
		{ _id: order._id, status: "pending" },
		{
			$set: {
				lastDecline: {
					at: now,
					kind: "held",
					reason: input.reason,
					tradeOfferId: input.tradeOfferId,
				},
				status: "held",
				tradeOfferId: input.tradeOfferId,
			},
		},
		{ returnDocument: "after" }
	).lean<OrderLean>();
	return Boolean(held);
}

/**
 * Audit a declined (or held) offer and tell the payer why when the order is
 * known. A held offer holds its order (no second payment while staff
 * review it); when the order cannot be held the bot must decline instead.
 */
export async function recordDecline(
	input: DeclineInput,
	now = new Date()
): Promise<{ recorded: true; state: "declined" | "held" }> {
	const order = await resolveDeclineOrder(input);
	const existing = await KeyTradeOfferModel.findOne({
		tradeOfferId: input.tradeOfferId,
	}).lean<{ reason?: string; state: KeyTradeOfferState }>();
	if (existing?.state === "fulfilled" || existing?.state === "claimed") {
		throw new TradebotError(
			409,
			"OFFER_ALREADY_PROCESSED",
			`Offer already ${existing.state}`
		);
	}
	if (existing) {
		// duplicate report (bot retry): keep the first decision
		return {
			recorded: true,
			state: existing.state === "held" ? "held" : "declined",
		};
	}
	const { reason, state } = await decideHold(order, input, now);
	await upsertOfferRecord({
		itemsToGive: input.itemsToGive,
		itemsToReceive: input.itemsToReceive,
		orderId: order?._id ?? null,
		partner: input.partner,
		reason,
		state,
		tradeOfferId: input.tradeOfferId,
		userId: order?.userId ?? null,
	});
	if (order) {
		await tellPayer(order, state, reason, input.tradeOfferId, now);
	}
	return { recorded: true, state };
}

/** A requested hold becomes a decline when the order cannot be held for the offer. */
async function decideHold(
	order: OrderLean | null,
	input: DeclineInput,
	now: Date
): Promise<{ reason: string; state: "declined" | "held" }> {
	if (input.state !== "held") {
		return { reason: input.reason, state: "declined" };
	}
	if (order && (await holdOrder(order, input, now))) {
		return { reason: input.reason, state: "held" };
	}
	return {
		reason: order?.status === "held" ? "ORDER_HELD" : "ORDER_NOT_PENDING",
		state: "declined",
	};
}

/** Last decline on the order (shown on /plus) + notification. */
async function tellPayer(
	order: OrderLean,
	state: "declined" | "held",
	reason: string,
	tradeOfferId: string,
	now: Date
): Promise<void> {
	const held = state === "held";
	if (!held && order.status !== "fulfilled") {
		await KeyPaymentOrderModel.updateOne(
			{ _id: order._id },
			{
				$set: {
					lastDecline: { at: now, kind: "declined", reason, tradeOfferId },
				},
			}
		);
	}
	await notify({
		message: held
			? `Your trade offer for Titan Plus is on hold for manual review: ${declineMessage(reason)} Do not send another offer.`
			: `Your trade offer for Titan Plus was declined: ${declineMessage(reason)}`,
		payload: { orderId: String(order._id), reason },
		recipientId: order.userId,
		title: held ? "Key payment on hold" : "Key payment declined",
		type: "tradebot.declined",
	});
}

export async function getOfferRecord(tradeOfferId: string) {
	const rec = await KeyTradeOfferModel.findOne({ tradeOfferId }).lean<{
		orderId?: ObjectId;
		reason?: string;
		state: KeyTradeOfferState;
		tradeOfferId: string;
	}>();
	return rec
		? {
				orderId: rec.orderId ? String(rec.orderId) : null,
				reason: rec.reason ?? "",
				state: rec.state,
				tradeOfferId: rec.tradeOfferId,
			}
		: null;
}

/** Orders whose offer the bot must still settle: accepted-but-unfulfilled, and held offers. */
export async function listUnfulfilled(limit = 100) {
	const rows = await KeyPaymentOrderModel.find({
		status: { $in: ["accepted", "held"] },
		tradeOfferId: { $type: "string" },
	})
		.sort({ acceptedAt: 1, createdAt: 1 })
		.limit(limit)
		.lean<OrderLean[]>();
	return rows.map((o) => ({
		acceptedAt: iso(o.acceptedAt),
		id: String(o._id),
		keysRequired: o.keysRequired,
		status: o.status as "accepted" | "held",
		steamId: o.steamId,
		tradeOfferId: o.tradeOfferId as string,
	}));
}

/* -------------------------------- fulfilment ------------------------------ */

export interface FulfilInput {
	/** Asset ids of the received keys. Bot: post-trade ids, count must equal keysRequired. */
	assetIds: string[];
	manualById?: Id | undefined;
	note?: string | undefined;
	orderId: string;
	receivedAt: Date;
	source: "bot" | "manual";
	/** Steam trade id of the completed exchange (bot). */
	tradeId?: string | undefined;
	/** Bot: required. Manual: optional real offer id (defaults to the order's offer, else manual:<orderId>). */
	tradeOfferId?: string | undefined;
	/** ETradeStatus the bot saw (bot: must be Complete). */
	tradeStatus?: number | undefined;
}

export interface PaymentLean {
	_id: ObjectId;
	assetIds: string[];
	bonusMonth: boolean;
	createdAt: Date;
	grantedMs: number;
	keys: number;
	manualById?: ObjectId;
	months: number;
	note?: string;
	orderId: ObjectId;
	paymentOrderId?: ObjectId;
	plusUntil?: Date;
	receivedAt: Date;
	refund?: {
		automatic?: boolean;
		flaggedAt?: Date;
		flaggedById?: ObjectId;
		note?: string;
		reason?: string;
		revokedMs?: number;
	};
	source: "bot" | "manual";
	steamId: string;
	tradeId?: string;
	tradeOfferId: string;
	tradeStatus?: number;
	userId: ObjectId;
	verifiedAt?: Date;
}

export const serializePayment = (p: PaymentLean) => ({
	assetIds: p.assetIds,
	bonusMonth: p.bonusMonth,
	createdAt: p.createdAt.toISOString(),
	grantedMs: p.grantedMs,
	id: String(p._id),
	keys: p.keys,
	months: p.months,
	note: p.note ?? "",
	orderId: String(p.orderId),
	plusUntil: iso(p.plusUntil),
	receivedAt: p.receivedAt.toISOString(),
	refund: p.refund?.flaggedAt
		? {
				automatic: p.refund.automatic === true,
				flaggedAt: iso(p.refund.flaggedAt),
				flaggedById: p.refund.flaggedById ? String(p.refund.flaggedById) : null,
				note: p.refund.note ?? "",
				reason: p.refund.reason ?? "CHARGEBACK",
				revokedMs: p.refund.revokedMs ?? 0,
			}
		: null,
	source: p.source,
	steamId: p.steamId,
	tradeId: p.tradeId ?? null,
	tradeOfferId: p.tradeOfferId,
	tradeStatus: p.tradeStatus ?? null,
	userId: String(p.userId),
	verifiedAt: iso(p.verifiedAt),
});
export type SerializedKeyPayment = ReturnType<typeof serializePayment>;

export interface FulfilResult {
	duplicate: boolean;
	payment: SerializedKeyPayment;
}

const FULFILLABLE: Record<FulfilInput["source"], KeyPaymentOrderStatus[]> = {
	// held: staff accepted the held offer on Steam; the bot fulfils once the trade is Complete
	bot: ["accepted", "held"],
	manual: ["pending", "accepted", "expired", "failed"],
};

/** Earlier payment for this offer (or, for manual fulfils, this order): idempotent replay. */
async function existingPayment(
	input: FulfilInput,
	session?: ClientSession
): Promise<FulfilResult | null> {
	const filters: Record<string, unknown>[] = [];
	if (input.tradeOfferId) {
		filters.push({ tradeOfferId: input.tradeOfferId });
	}
	filters.push({ orderId: input.orderId });
	const rows = await KeyPaymentModel.find({ $or: filters }, null, {
		session,
	}).lean<PaymentLean[]>();
	const byOffer = input.tradeOfferId
		? rows.find((p) => p.tradeOfferId === input.tradeOfferId)
		: undefined;
	if (byOffer) {
		if (String(byOffer.orderId) !== input.orderId) {
			throw new TradebotError(
				409,
				"OFFER_ORDER_MISMATCH",
				"This trade offer already paid a different order"
			);
		}
		return { duplicate: true, payment: serializePayment(byOffer) };
	}
	const byOrder = rows.find((p) => String(p.orderId) === input.orderId);
	if (byOrder) {
		if (input.source === "manual" && !input.tradeOfferId) {
			return { duplicate: true, payment: serializePayment(byOrder) };
		}
		throw new TradebotError(
			409,
			"ALREADY_FULFILLED",
			"Order already fulfilled by another payment"
		);
	}
	return null;
}

/** The order to fulfil, after every status/offer/count check (inside the transaction). */
async function loadFulfillableOrder(
	input: FulfilInput,
	keyCount: number,
	session: ClientSession
): Promise<OrderLean> {
	const order = await KeyPaymentOrderModel.findById(input.orderId, null, {
		session,
	}).lean<OrderLean>();
	if (!order) {
		throw new TradebotError(404, "ORDER_NOT_FOUND", "Order not found");
	}
	if (input.source === "manual" && order.status === "held") {
		throw new TradebotError(
			409,
			"ORDER_HELD",
			"This order's offer is on hold: accept it on Steam once any trade hold is over; the bot fulfils it when the trade is complete"
		);
	}
	if (!FULFILLABLE[input.source].includes(order.status)) {
		throw new TradebotError(
			409,
			"ORDER_NOT_FULFILLABLE",
			`Order is ${order.status}`
		);
	}
	if (input.source === "bot") {
		if (order.tradeOfferId !== input.tradeOfferId) {
			throw new TradebotError(
				409,
				"OFFER_ORDER_MISMATCH",
				"Trade offer does not belong to this order"
			);
		}
		if (input.tradeStatus !== TRADE_STATUS_COMPLETE) {
			throw new TradebotError(
				422,
				"TRADE_NOT_COMPLETE",
				"The Steam trade is not complete"
			);
		}
		if (keyCount !== order.keysRequired) {
			throw new TradebotError(
				422,
				"KEY_COUNT_MISMATCH",
				`Expected ${order.keysRequired} keys, got ${keyCount}`
			);
		}
	}
	return order;
}

/** Offer id recorded for the payment (read inside the transaction: never races a bot claim). */
function paymentOfferId(input: FulfilInput, order: OrderLean): string {
	if (order.tradeOfferId) {
		if (input.tradeOfferId && input.tradeOfferId !== order.tradeOfferId) {
			throw new TradebotError(
				409,
				"OFFER_ORDER_MISMATCH",
				`This order was claimed by trade offer ${order.tradeOfferId}`
			);
		}
		return order.tradeOfferId;
	}
	return input.tradeOfferId ?? `manual:${String(order._id)}`;
}

/** Defence against leaked bot credentials: no asset paid twice, bounded fulfil rate. */
async function assertPaymentLimits(
	assetIds: string[],
	/** Max bot fulfils per hour (null = no rate cap, staff fulfil). */
	hourlyCap: number | null,
	now: Date,
	session: ClientSession
): Promise<void> {
	if (assetIds.length > 0) {
		const reused = await KeyPaymentModel.exists({
			assetIds: { $in: assetIds },
		}).session(session);
		if (reused) {
			throw new TradebotError(
				409,
				"ASSETS_ALREADY_PAID",
				"These keys were already recorded for another payment"
			);
		}
	}
	if (hourlyCap === null) {
		return;
	}
	const lastHour = await KeyPaymentModel.countDocuments(
		{ createdAt: { $gt: new Date(now.getTime() - 3_600_000) }, source: "bot" },
		{ session }
	);
	if (lastHour >= hourlyCap) {
		throw new TradebotError(
			429,
			"FULFIL_RATE_LIMITED",
			"Too many key payments this hour; will retry"
		);
	}
}

interface PaymentContext {
	assetIds: string[];
	config: TradebotConfig;
	input: FulfilInput;
	now: Date;
	order: OrderLean;
	session: ClientSession;
	tradeOfferId: string;
}

/** Billing row (PaymentOrder) of a key payment, unique per offer. */
async function createBillingRow(
	ctx: PaymentContext,
	keys: number,
	amountCents: number
) {
	const { order } = ctx;
	const months = `${order.months} month${order.months > 1 ? "s" : ""}`;
	const keyText = `${keys} TF2 key${keys > 1 ? "s" : ""}`;
	const [paymentOrder] = await PaymentOrderModel.create(
		[
			{
				amountCents,
				billingReason: "purchase",
				currency: "usd",
				polarOrderId: `tf2keys:${ctx.tradeOfferId}`,
				productName: `Titan Plus — ${months} (${keyText})`,
				slug: "titan-plus",
				status: "processing",
				userId: order.userId,
			},
		],
		{ session: ctx.session }
	);
	if (!paymentOrder) {
		throw new Error("payment order insert failed");
	}
	return paymentOrder;
}

/** Ledger row (KeyPayment): unique per offer and per order. */
async function createLedgerRow(
	ctx: PaymentContext,
	keys: number,
	paymentOrderId: ObjectId,
	grant: Awaited<ReturnType<typeof grantPlusPurchase>>
) {
	const { input, order } = ctx;
	const trade =
		input.tradeStatus === undefined
			? {}
			: {
					tradeId: input.tradeId,
					tradeStatus: input.tradeStatus,
					verifiedAt: ctx.now,
				};
	const [payment] = await KeyPaymentModel.create(
		[
			{
				assetIds: ctx.assetIds,
				bonusMonth: grant.bonusMonth,
				grantedMs: grant.grantedMs,
				keys,
				manualById: input.manualById,
				months: order.months,
				note: input.note ?? "",
				orderId: order._id,
				paymentOrderId,
				plusUntil: new Date(grant.plusUntil),
				receivedAt: input.receivedAt,
				source: input.source,
				steamId: order.steamId,
				tradeOfferId: ctx.tradeOfferId,
				...trade,
				userId: order.userId,
			},
		],
		{ session: ctx.session }
	);
	if (!payment) {
		throw new Error("key payment insert failed");
	}
	return payment;
}

/** Billing row, Titan+ grant, ledger row, order → fulfilled, offer record (inside the fulfil transaction). */
async function recordPayment(ctx: PaymentContext): Promise<FulfilResult> {
	const { input, order, session, tradeOfferId } = ctx;
	const profile = await getProfileByUserId(order.userId, session);
	const keys =
		input.source === "bot" ? ctx.assetIds.length : order.keysRequired;
	const amountCents = keys * ctx.config.keyValueCents;
	const paymentOrder = await createBillingRow(ctx, keys, amountCents);
	const grant = await grantPlusPurchase(
		profile,
		{
			amountCents,
			currency: "USD",
			durationMs: order.months * PLUS_MONTH_MS,
			firstTimeEligible: true,
			grantedById: input.manualById,
			paymentOrderId: paymentOrder._id,
		},
		session
	);
	const fulfilledAt = new Date();
	await PaymentOrderModel.updateOne(
		{ _id: paymentOrder._id },
		{
			$set: {
				fulfilledAt,
				fulfilment: { ...grant, keyPaymentOrderId: String(order._id) },
				status: "fulfilled",
			},
		},
		{ session }
	);
	const payment = await createLedgerRow(ctx, keys, paymentOrder._id, grant);
	// Guard on the status AND the offer read in this transaction: a concurrent
	// claim makes this a write conflict (retried) instead of an overwrite.
	const updated = await KeyPaymentOrderModel.updateOne(
		{
			_id: order._id,
			status: order.status,
			tradeOfferId: order.tradeOfferId ?? { $exists: false },
		},
		{
			$set: {
				bonusMonth: grant.bonusMonth,
				fulfilledAt,
				plusUntil: new Date(grant.plusUntil),
				status: "fulfilled",
				tradeOfferId,
			},
			$unset: { open: "" },
		},
		{ session }
	);
	if (updated.modifiedCount !== 1) {
		throw new TradebotError(409, "ORDER_CHANGED", "Order changed, retry");
	}
	await upsertOfferRecord(
		{
			orderId: order._id,
			partner: order.steamId,
			state: "fulfilled",
			tradeOfferId,
			userId: order.userId,
		},
		session
	);
	return {
		duplicate: false,
		payment: serializePayment(payment.toObject() as PaymentLean),
	};
}

/**
 * Keys received → grant Titan+ exactly once per trade offer / order:
 * order → fulfilled, KeyPayment ledger row, PaymentOrder + Titan+ grant
 * (commerce grantPlusPurchase: months, first-time bonus, donation,
 * notification, activity) — all in one transaction.
 */
export async function fulfilOrder(
	input: FulfilInput,
	config: TradebotConfig,
	now = new Date()
): Promise<FulfilResult> {
	if (!mongoose.Types.ObjectId.isValid(input.orderId)) {
		throw new TradebotError(404, "ORDER_NOT_FOUND", "Order not found");
	}
	if (input.source === "bot" && !input.tradeOfferId) {
		throw new TradebotError(400, "OFFER_REQUIRED", "tradeOfferId is required");
	}
	const assetIds = [...new Set(input.assetIds)];
	if (assetIds.length !== input.assetIds.length) {
		throw new TradebotError(400, "DUPLICATE_ASSETS", "Duplicate asset ids");
	}
	const replay = await existingPayment(input);
	if (replay) {
		return replay;
	}
	try {
		return await withTransaction(async (session) => {
			const again = await existingPayment(input, session);
			if (again) {
				return again;
			}
			const order = await loadFulfillableOrder(input, assetIds.length, session);
			const tradeOfferId = paymentOfferId(input, order);
			await assertPaymentLimits(
				assetIds,
				input.source === "bot" ? config.maxBotFulfilsPerHour : null,
				now,
				session
			);
			return recordPayment({
				assetIds,
				config,
				input,
				now,
				order,
				session,
				tradeOfferId,
			});
		});
	} catch (error) {
		// A concurrent fulfil of the same offer/order committed first.
		if (isDuplicateKey(error)) {
			const winner = await existingPayment(input);
			if (winner) {
				return winner;
			}
			throw wrapError(
				error,
				409,
				"ALREADY_FULFILLED",
				"Order already fulfilled by another payment"
			);
		}
		throw error;
	}
}

/* ------------------------ refunds and trade reversals ---------------------- */

interface RefundOptions {
	adminId?: Id | undefined;
	automatic: boolean;
	note: string;
	reason: "CHARGEBACK" | "STEAM_ROLLBACK";
	revokePlus: boolean;
}

/** Set the refund flag (or, on an already flagged payment, the revoked time). */
async function writeRefundFlag(
	payment: PaymentLean,
	flagged: boolean,
	revokedMs: number,
	options: RefundOptions,
	now: Date,
	session: ClientSession
): Promise<void> {
	const res = flagged
		? await KeyPaymentModel.updateOne(
				{ _id: payment._id },
				{ $set: { "refund.revokedMs": revokedMs } },
				{ session }
			)
		: await KeyPaymentModel.updateOne(
				{ _id: payment._id, "refund.flaggedAt": { $exists: false } },
				{
					$set: {
						refund: {
							automatic: options.automatic,
							flaggedAt: now,
							...(options.adminId ? { flaggedById: options.adminId } : {}),
							note: options.note,
							reason: options.reason,
							revokedMs,
						},
					},
				},
				{ session }
			);
	if (res.matchedCount !== 1) {
		throw new TradebotError(409, "ALREADY_FLAGGED", "Payment already flagged");
	}
}

/** Billing row refunded, Donation removed (goal, top supporters, billing), order marked. */
async function markLedgersRefunded(
	payment: PaymentLean,
	now: Date,
	session: ClientSession
): Promise<void> {
	const paymentOrder = await PaymentOrderModel.findOneAndUpdate(
		{
			...(payment.paymentOrderId
				? { _id: payment.paymentOrderId }
				: { polarOrderId: `tf2keys:${payment.tradeOfferId}` }),
			status: "fulfilled",
		},
		{ $set: { status: "refunded" } },
		{ session }
	).lean<{ _id: ObjectId }>();
	const donationOrderId = payment.paymentOrderId ?? paymentOrder?._id;
	if (donationOrderId) {
		await DonationModel.deleteOne(
			{ paymentOrderId: donationOrderId },
			{ session }
		);
	}
	await KeyPaymentOrderModel.updateOne(
		{ _id: payment.orderId },
		{ $set: { refundedAt: now } },
		{ session }
	);
}

/**
 * Flag a payment refunded: removes its Donation (monthly goal, top
 * supporters, billing), marks the PaymentOrder refunded and the order, and
 * optionally revokes the Titan+ it granted (recording what was actually
 * removed). A flagged payment can still be revoked later, once.
 */
function refundPayment(
	paymentId: Id,
	options: RefundOptions,
	now = new Date()
) {
	return withTransaction(async (session) => {
		const payment = await KeyPaymentModel.findById(paymentId, null, {
			session,
		}).lean<PaymentLean>();
		if (!payment) {
			throw new TradebotError(404, "PAYMENT_NOT_FOUND", "Payment not found");
		}
		const flagged = Boolean(payment.refund?.flaggedAt);
		const revoke =
			options.revokePlus &&
			payment.grantedMs > 0 &&
			!((payment.refund?.revokedMs ?? 0) > 0);
		if (flagged && !revoke) {
			throw new TradebotError(
				409,
				"ALREADY_FLAGGED",
				"Payment already flagged"
			);
		}
		const revokedMs = revoke
			? await shortenPlus(payment.userId, payment.grantedMs, session, now)
			: (payment.refund?.revokedMs ?? 0);
		await writeRefundFlag(payment, flagged, revokedMs, options, now, session);
		if (!flagged) {
			await markLedgersRefunded(payment, now, session);
		}
		const fresh = await KeyPaymentModel.findById(payment._id, null, {
			session,
		}).lean<PaymentLean>();
		return serializePayment(fresh ?? payment);
	});
}

/** Fulfilled bot payments whose trade status is due for a re-check (rollback detection). */
export async function listPaymentsToVerify(now = new Date(), limit = 50) {
	const rows = await KeyPaymentModel.find({
		$or: [
			{ verifiedAt: { $exists: false } },
			{ verifiedAt: { $lt: new Date(now.getTime() - VERIFY_EVERY_MS) } },
		],
		receivedAt: { $gte: new Date(now.getTime() - VERIFY_WINDOW_MS) },
		"refund.flaggedAt": { $exists: false },
		source: "bot",
	})
		.sort({ verifiedAt: 1 })
		.limit(limit)
		.lean<PaymentLean[]>();
	return rows.map((p) => ({
		orderId: String(p.orderId),
		receivedAt: p.receivedAt.toISOString(),
		tradeOfferId: p.tradeOfferId,
	}));
}

/**
 * Bot report of a fulfilled trade's current ETradeStatus. A rollback (Steam
 * Support, failed commit, escrow rollback) reverses the payment: refund
 * flag, Titan+ revoked, Donation removed, payer notified and blocked from
 * paying with keys again.
 */
export async function recordTradeVerification(
	input: { tradeOfferId: string; tradeStatus: number },
	now = new Date()
): Promise<{ reversed: boolean }> {
	const payment = await KeyPaymentModel.findOne({
		tradeOfferId: input.tradeOfferId,
	}).lean<PaymentLean>();
	if (!payment) {
		throw new TradebotError(404, "PAYMENT_NOT_FOUND", "Payment not found");
	}
	await KeyPaymentModel.updateOne(
		{ _id: payment._id },
		{ $set: { tradeStatus: input.tradeStatus, verifiedAt: now } }
	);
	if (!TRADE_ROLLED_BACK.has(input.tradeStatus)) {
		return { reversed: false };
	}
	try {
		await refundPayment(
			payment._id,
			{
				automatic: true,
				note: `Steam trade status ${input.tradeStatus} (rolled back)`,
				reason: "STEAM_ROLLBACK",
				revokePlus: true,
			},
			now
		);
	} catch (error) {
		if (!(error instanceof TradebotError && error.code === "ALREADY_FLAGGED")) {
			throw error;
		}
	}
	await notify({
		message:
			"Your TF2 key payment was reversed on Steam, so the Titan Plus time it bought was removed. Contact support if this is a mistake.",
		payload: { tradeOfferId: input.tradeOfferId },
		recipientId: payment.userId,
		title: "Key payment reversed",
		type: "tradebot.reversed",
	});
	return { reversed: true };
}

/* ---------------------------------- admin --------------------------------- */

export interface AdminFulfilInput {
	/** Received asset ids (validated like the bot's; never paid twice). */
	assetIds?: string[] | undefined;
	note: string;
	/** Real Steam offer that paid the order; must match the order's claimed offer when it has one. */
	tradeOfferId?: string | undefined;
}

/**
 * Staff fulfil (e.g. keys received outside the bot). The order and its offer
 * id are read inside the fulfil transaction, so this never races a bot claim
 * and never overwrites the claimed offer. Held orders are refused: the bot
 * fulfils them once the trade is complete.
 */
export function adminFulfil(
	orderId: string,
	adminId: Id,
	input: AdminFulfilInput,
	config: TradebotConfig
): Promise<FulfilResult> {
	return fulfilOrder(
		{
			assetIds: input.assetIds ?? [],
			manualById: adminId,
			note: input.note,
			orderId,
			receivedAt: new Date(),
			source: "manual",
			tradeOfferId: input.tradeOfferId,
		},
		config
	);
}

/**
 * Close an order whose keys never arrived (stuck accepted, held, pending):
 * frees the user's open-order slot. A still-active offer is then declined by
 * the bot (its offer record becomes "released").
 */
export async function adminFailOrder(
	orderId: string,
	adminId: Id,
	note: string,
	config: TradebotConfig,
	now = new Date()
): Promise<SerializedKeyOrder> {
	const order = await withTransaction(async (session) => {
		const updated = await KeyPaymentOrderModel.findOneAndUpdate(
			{ _id: orderId, status: { $in: ["pending", "accepted", "held"] } },
			{
				$set: {
					failureReason: `${note} (staff ${String(adminId)})`,
					lastDecline: {
						at: now,
						kind: "released",
						reason: "ADMIN_FAILED",
						tradeOfferId: "",
					},
					status: "failed",
				},
				$unset: { open: "" },
			},
			{ returnDocument: "after", session }
		).lean<OrderLean>();
		if (!updated) {
			throw new TradebotError(
				409,
				"ORDER_NOT_FAILABLE",
				"Only pending, held or accepted orders can be closed"
			);
		}
		if (updated.tradeOfferId) {
			await upsertOfferRecord(
				{
					orderId: updated._id,
					partner: updated.steamId,
					reason: "ADMIN_FAILED",
					state: "released",
					tradeOfferId: updated.tradeOfferId,
					userId: updated.userId,
				},
				session
			);
		}
		await notify(
			{
				message: `Your key payment order ${updated.code} was closed by staff: ${note}`,
				payload: { orderId: String(updated._id) },
				recipientId: updated.userId,
				title: "Key payment order closed",
				type: "tradebot.failed",
			},
			session
		);
		return updated;
	});
	return serializeOrder(order, config, now.getTime());
}

/** Flag a payment as refunded/disputed (keys returned or charged back); optionally revoke the Titan+ granted. */
export function adminFlagRefund(
	paymentId: string,
	adminId: Id,
	input: { note: string; revokePlus: boolean }
) {
	return refundPayment(paymentId, {
		adminId,
		automatic: false,
		note: input.note,
		reason: "CHARGEBACK",
		revokePlus: input.revokePlus,
	});
}
