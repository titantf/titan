// Items received → the order is paid, exactly once per trade offer and per
// order, in one transaction: Titan+ through the commerce grant function, gems
// and credits through ./exchange-credit.

import type { BotItem } from "@hype/contracts/bot-exchange";
import {
	KeyPaymentModel,
	KeyPaymentOrderModel,
	type KeyPaymentOrderStatus,
	mongoose,
	PaymentOrderModel,
	PLUS_MONTH_MS,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { isDuplicateKey } from "../commerce/errors";
import { grantPlusPurchase } from "../commerce/polar";
import type { ClientSession, ObjectId } from "../commerce/types";
import { getProfileByUserId } from "../commerce/users";
import type { TradebotConfig } from "./config";
import { TradebotError, wrapError } from "./errors";
import { creditExchangeOrder } from "./exchange-credit";
import { itemsRequired, orderTerms } from "./products";
import {
	type Id,
	type OrderLean,
	type PaymentLean,
	type SerializedKeyPayment,
	serializePayment,
	upsertOfferRecord,
} from "./records";
import { creditAllowed, OFFER_STATE } from "./trade-states";

export interface FulfilInput {
	/** Asset ids of the received items. Bot: post-trade ids, as many as the order asks for. */
	assetIds: string[];
	/** Bot: what every received item is (must be what the order asks for). */
	item?: BotItem | undefined;
	manualById?: Id | undefined;
	note?: string | undefined;
	/** ETradeOfferState the bot saw (bot: Accepted when sent; anything else is refused). */
	offerState?: number | undefined;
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

export interface FulfilResult {
	duplicate: boolean;
	payment: SerializedKeyPayment;
}

const FULFILLABLE: Record<FulfilInput["source"], KeyPaymentOrderStatus[]> = {
	// held: staff accepted the held offer on Steam; the bot fulfils once the trade is Complete
	bot: ["accepted", "held"],
	// cancelled: the player may still accept the bot's offer, and a late one is left to staff
	manual: ["pending", "accepted", "expired", "cancelled", "failed"],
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
	itemCount: number,
	session: ClientSession
): Promise<OrderLean> {
	const order = await KeyPaymentOrderModel.findById(input.orderId, null, {
		session,
	}).lean<OrderLean>();
	if (!order) {
		throw new TradebotError(404, "ORDER_NOT_FOUND", "Order not found");
	}
	// The rule of withdrawals (./payout-order `assertNotOwn`).
	if (
		input.source === "manual" &&
		String(order.userId) === String(input.manualById)
	) {
		throw new TradebotError(
			403,
			"ORDER_OWN",
			"Another admin has to handle your own order"
		);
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
		// Credit only an Accepted offer with a Complete exchange: never Active,
		// InEscrow or CreatedNeedsConfirmation (#1253).
		const offerState = input.offerState ?? OFFER_STATE.Accepted;
		if (!creditAllowed({ offerState, tradeStatus: input.tradeStatus })) {
			throw offerState === OFFER_STATE.Accepted
				? new TradebotError(
						422,
						"TRADE_NOT_COMPLETE",
						"The Steam trade is not complete"
					)
				: new TradebotError(
						422,
						"OFFER_NOT_ACCEPTED",
						"The Steam offer is not accepted"
					);
		}
		const { give } = orderTerms(order);
		if ((input.item ?? "keys") !== give) {
			throw new TradebotError(
				422,
				"ITEM_MISMATCH",
				`This order is paid with ${give}`
			);
		}
		const expected = itemsRequired(order);
		if (itemCount !== expected) {
			throw new TradebotError(
				422,
				"KEY_COUNT_MISMATCH",
				`Expected ${expected} ${give}, got ${itemCount}`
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
				"These items were already recorded for another payment"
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
			"Too many payments this hour; will retry"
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

/** What the payment gave the player, as the ledger row records it. */
interface PaidOut {
	bonusMonth?: boolean;
	exchangeOrderId?: ObjectId;
	grantedMs?: number;
	paymentOrderId?: ObjectId;
	plusUntil?: Date;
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
	count: number,
	paid: PaidOut
) {
	const { input, order } = ctx;
	const terms = orderTerms(order);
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
				...paid,
				keys: terms.give === "keys" ? count : 0,
				manualById: input.manualById,
				months: order.months,
				note: input.note ?? "",
				orderId: order._id,
				payout: terms.payout,
				product: terms.product,
				receivedAt: input.receivedAt,
				refined: terms.give === "refined" ? count : 0,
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

/** Billing row and Titan+ grant of a key payment. */
async function payPlus(ctx: PaymentContext, keys: number): Promise<PaidOut> {
	const { input, order, session } = ctx;
	const profile = await getProfileByUserId(order.userId, session);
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
	await PaymentOrderModel.updateOne(
		{ _id: paymentOrder._id },
		{
			$set: {
				fulfilledAt: new Date(),
				fulfilment: { ...grant, keyPaymentOrderId: String(order._id) },
				status: "fulfilled",
			},
		},
		{ session }
	);
	return {
		bonusMonth: grant.bonusMonth,
		grantedMs: grant.grantedMs,
		paymentOrderId: paymentOrder._id,
		plusUntil: new Date(grant.plusUntil),
	};
}

/** Pay the order out, ledger row, order → fulfilled, offer record (inside the fulfil transaction). */
async function recordPayment(ctx: PaymentContext): Promise<FulfilResult> {
	const { order, session, tradeOfferId } = ctx;
	const count =
		ctx.input.source === "bot" ? ctx.assetIds.length : itemsRequired(order);
	const fulfilledAt = new Date();
	const paid: PaidOut =
		orderTerms(order).product === "plus"
			? await payPlus(ctx, count)
			: await creditExchangeOrder(order, fulfilledAt, session);
	const payment = await createLedgerRow(ctx, count, paid);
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
				...(paid.plusUntil
					? { bonusMonth: paid.bonusMonth, plusUntil: paid.plusUntil }
					: {}),
				fulfilledAt,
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
 * Items received → pay the order out exactly once per trade offer / order:
 * order → fulfilled, KeyPayment ledger row, and either PaymentOrder + Titan+
 * grant (commerce grantPlusPurchase: months, first-time bonus, donation,
 * notification, activity) or the gems / credits, all in one transaction.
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
