// Gem withdrawals sent by the bot. Off until it is switched on and the start
// date has passed (./config payoutsOpen), and stopped at once by the
// `botWithdrawals` switch in /admin/flags; staff deliver by hand until then,
// and any withdrawal they do not hand over stays in their queue.
//
//   approve (staff) → claim (bot, once) → sent (offer id) → active → settle
//
// The bot only learns what an approved withdrawal says: how much Refined
// Metal or which exact items, for which account. The order stays "pending" all
// the way and moves once, to delivered or refunded, in the same transaction as
// the player's gems. Nothing is sent a second time by itself: whatever is unclear ends in
// "review" and waits for staff.
import type {
	BotPayoutOrder,
	BotPayoutState,
} from "@hype/contracts/bot-exchange";
import { ExchangeOrderModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { SCRAP_PER_REFINED } from "../commerce/constants";
import { isDuplicateKey } from "../commerce/errors";
import { isItemOrder, orderItems } from "../commerce/item-order";
import { settleUser } from "../commerce/order-settle";
import type { ClientSession, ObjectId } from "../commerce/types";
import { notify } from "../commerce/users";
import { itemsOpen, type TradebotConfig } from "./config";
import { TradebotError, wrapError } from "./errors";
import {
	conflict,
	findOrder,
	orderValue,
	type PayoutOrderLean,
	payoutTarget,
	sendingAllowed,
	steamWaitSince,
	WITHDRAWAL,
} from "./payout-order";
import {
	assertRequirements,
	nextApproved,
	steamBansOf,
	stillAllowed,
} from "./payout-requirements";
import { TRADE_STATUS_COMPLETE } from "./records";

const DAY_MS = 86_400_000;

/**
 * Refined the bot took for other withdrawals in the last 24 hours (failed ones
 * gave it back). One that was handed over again keeps its first claim.
 */
export async function sentToday(
	now: Date,
	except: ObjectId,
	session?: ClientSession
): Promise<number> {
	const [row] = await ExchangeOrderModel.aggregate<{ scrap: number }>([
		{
			$match: {
				_id: { $ne: except },
				"payout.claimedAt": { $gt: new Date(now.getTime() - DAY_MS) },
				"payout.state": {
					$in: ["approved", "sending", "sent", "done", "review"],
				},
				type: WITHDRAWAL.type,
			},
		},
		{ $group: { _id: null, scrap: { $sum: "$amount" } } },
	]).session(session ?? null);
	return (row?.scrap ?? 0) / SCRAP_PER_REFINED;
}

/** Steam answered, or it no longer matters whether it does. */
const NO_STEAM_WAIT = {
	"payout.steamWaitSince": "",
	"payout.steamWaitTriedAt": "",
} as const;

/** The order is no longer something the bot may send: staff look at it. */
const toReview = (orderId: ObjectId, reason: string, session: ClientSession) =>
	ExchangeOrderModel.updateOne(
		{ _id: orderId, ...WITHDRAWAL, "payout.state": "approved" },
		{
			$set: { "payout.reason": reason, "payout.state": "review" },
			$unset: NO_STEAM_WAIT,
		},
		{ session }
	);

/**
 * Steam did not answer: the order keeps its place, and staff see since when.
 * After a break (switched off, bot away) the wait starts again.
 */
const waitForSteam = (
	order: PayoutOrderLean,
	now: Date,
	session: ClientSession
) =>
	ExchangeOrderModel.updateOne(
		{ _id: order._id, ...WITHDRAWAL, "payout.state": "approved" },
		{
			$set: {
				"payout.steamWaitSince": steamWaitSince(order.payout, now) ?? now,
				"payout.steamWaitTriedAt": now,
			},
		},
		{ session }
	);

/** Steam answered, but the order has to wait for something else. */
const waitForTurn = (orderId: ObjectId, session?: ClientSession) =>
	ExchangeOrderModel.updateOne(
		{ _id: orderId, "payout.steamWaitSince": { $exists: true } },
		{ $unset: NO_STEAM_WAIT },
		session ? { session } : {}
	);

/**
 * The bot takes the oldest approved withdrawal. It can be taken once, and only
 * while no other one is being sent (unique index), so a repeated or parallel
 * claim never hands out a second one. `items`: this bot can send picked items.
 */
export async function claimPayout(
	config: TradebotConfig,
	now = new Date(),
	items = false
): Promise<BotPayoutOrder | null> {
	if (!(await sendingAllowed(config, now))) {
		return null;
	}
	const takesItems = items && itemsOpen(config);
	const next = await nextApproved(takesItems);
	if (!next) {
		return null;
	}
	// May ask Steam, so before the transaction.
	const steam = await steamBansOf(next);
	try {
		return await withTransaction(async (session) => {
			const order = await nextApproved(takesItems, session);
			// Another one came first since: the bot's next question takes it.
			if (!(order && String(order._id) === String(next._id))) {
				return null;
			}
			let target: BotPayoutOrder;
			try {
				target = await payoutTarget(order, config, session);
				if (!(await assertRequirements(order, steam, now, session))) {
					await waitForSteam(order, now, session);
					return null; // stays approved
				}
			} catch (error) {
				if (!(error instanceof TradebotError)) {
					throw error;
				}
				await toReview(order._id, error.code, session);
				return null;
			}
			const today = await sentToday(now, order._id, session);
			if (today + orderValue(order) > config.payouts.dailyRefined) {
				await waitForTurn(order._id, session);
				return null; // stays approved; taken once the day has room again
			}
			const { modifiedCount } = await ExchangeOrderModel.updateOne(
				{ _id: order._id, ...WITHDRAWAL, "payout.state": "approved" },
				{
					$set: { "payout.claimedAt": now, "payout.state": "sending" },
					$unset: NO_STEAM_WAIT,
				},
				{ session }
			);
			return modifiedCount === 1 ? target : null;
		});
	} catch (error) {
		if (isDuplicateKey(error)) {
			// The claim, and that Steam had answered, were rolled back together.
			await waitForTurn(next._id);
			throw wrapError(
				error,
				409,
				"PAYOUT_BUSY",
				"Another withdrawal is still being sent"
			);
		}
		throw error;
	}
}

/**
 * The bot's last question before it makes the offer: still switched on, still
 * the bot's to send (staff may have taken it back since the claim), and does
 * the player still meet every requirement? It changes nothing.
 */
export async function payoutReady(
	orderId: string,
	config: TradebotConfig,
	now = new Date()
): Promise<{ ready: boolean }> {
	if (!(await sendingAllowed(config, now))) {
		return { ready: false };
	}
	const claimed = await ExchangeOrderModel.findOne({
		_id: orderId,
		...WITHDRAWAL,
		"payout.state": "sending",
		"payout.tradeOfferId": { $exists: false },
	}).lean<PayoutOrderLean>();
	if (!claimed || (isItemOrder(claimed) && !itemsOpen(config))) {
		return { ready: false };
	}
	return { ready: await stillAllowed(claimed, now) };
}

/** The offer holds what the order says: the picked copies, or that much metal. */
function holdsOrder(order: PayoutOrderLean, assetIds: string[]): boolean {
	const unique = new Set(assetIds);
	if (unique.size !== assetIds.length) {
		return false;
	}
	return isItemOrder(order)
		? unique.size === orderItems(order).length &&
				orderItems(order).every((item) => unique.has(item.assetId))
		: unique.size * SCRAP_PER_REFINED === order.amount;
}

/** The offer exists on Steam (not confirmed yet). 409 = the bot must cancel it. */
export async function recordPayoutSent(
	input: { assetIds: string[]; orderId: string; tradeOfferId: string },
	now = new Date()
): Promise<{ recorded: true }> {
	const order = await findOrder(input.orderId);
	const { payout } = order;
	if (
		payout?.tradeOfferId === input.tradeOfferId &&
		(payout.state === "sent" || payout.state === "done")
	) {
		return { recorded: true };
	}
	if (!holdsOrder(order, input.assetIds)) {
		throw conflict(
			"PAYOUT_MISMATCH",
			"The offer does not hold what the withdrawal says"
		);
	}
	const { modifiedCount } = await ExchangeOrderModel.updateOne(
		{ _id: order._id, ...WITHDRAWAL, "payout.state": "sending" },
		{
			$set: {
				"payout.assetIds": input.assetIds,
				"payout.sentAt": now,
				"payout.state": "sent",
				"payout.tradeOfferId": input.tradeOfferId,
			},
		}
	);
	if (modifiedCount !== 1) {
		throw conflict("PAYOUT_NOT_OPEN", "This withdrawal has no open claim");
	}
	return { recorded: true };
}

/** The offer was confirmed: the player can accept it now. Told once. */
export function recordPayoutActive(
	input: { orderId: string; tradeOfferId: string },
	now = new Date()
): Promise<{ notified: boolean }> {
	return withTransaction(async (session) => {
		const order = await ExchangeOrderModel.findOneAndUpdate(
			{
				_id: input.orderId,
				...WITHDRAWAL,
				"payout.activeAt": { $exists: false },
				"payout.state": "sent",
				"payout.tradeOfferId": input.tradeOfferId,
			},
			{ $set: { "payout.activeAt": now } },
			{ session }
		).lean<PayoutOrderLean>();
		if (!order) {
			return { notified: false };
		}
		const count = orderItems(order).length;
		const content =
			count === 0
				? `${orderValue(order)} refined`
				: `your ${count === 1 ? "item" : `${count} items`}`;
		await notify(
			{
				message: `The titan.tf bot sent you a trade offer with ${content}. Accept it on Steam; it asks for nothing back.`,
				// Our own page, which has the button to the offer on Steam: linkFor
				// refuses an address of another site.
				payload: { href: "/orders", orders: [input.orderId] },
				recipientId: order.userId,
				title: count === 0 ? "Your metal is ready" : "Your items are ready",
				type: "exchange.offer",
			},
			session
		);
		return { notified: true };
	});
}

/**
 * The player accepted, and Steam has not finished the trade. Counted from the
 * first report; a trade that Steam holds has its own end date, so it stops.
 */
export async function recordPayoutAccepted(
	input: { held: boolean; orderId: string; tradeOfferId: string },
	now = new Date()
): Promise<{ recorded: boolean }> {
	const { modifiedCount } = await ExchangeOrderModel.updateOne(
		{
			_id: input.orderId,
			...WITHDRAWAL,
			"payout.acceptedAt": { $exists: input.held },
			"payout.state": "sent",
			"payout.tradeOfferId": input.tradeOfferId,
		},
		input.held
			? { $unset: { "payout.acceptedAt": "" } }
			: { $set: { "payout.acceptedAt": now } }
	);
	return { recorded: modifiedCount === 1 };
}

export type PayoutResult = "delivered" | "failed";

/**
 * Steam's final word on an offer the bot made. delivered needs a complete
 * trade; failed (declined, expired, cancelled: the metal never left) gives the
 * gems and the stock back. Either happens once, replays change nothing.
 */
export function settlePayout(
	input: {
		orderId: string;
		reason?: string | undefined;
		result: PayoutResult;
		tradeId?: string | undefined;
		tradeOfferId: string;
		tradeStatus?: number | undefined;
	},
	now = new Date()
): Promise<{ duplicate: boolean; state: BotPayoutState }> {
	const delivered = input.result === "delivered";
	if (
		delivered &&
		!(input.tradeStatus === TRADE_STATUS_COMPLETE && input.tradeId)
	) {
		throw new TradebotError(
			422,
			"TRADE_NOT_COMPLETE",
			"Only a complete Steam trade delivers a withdrawal"
		);
	}
	const state = delivered ? "done" : "returned";
	return withTransaction(async (session) => {
		const order = await ExchangeOrderModel.findOneAndUpdate(
			{
				_id: input.orderId,
				...WITHDRAWAL,
				"payout.state": "sent",
				"payout.tradeOfferId": input.tradeOfferId,
			},
			{
				$set: {
					handledAt: now,
					"payout.state": state,
					status: delivered ? "delivered" : "refunded",
					...(input.reason ? { "payout.reason": input.reason } : {}),
					...(input.tradeId ? { "payout.tradeId": input.tradeId } : {}),
					...(input.tradeStatus === undefined
						? {}
						: { "payout.tradeStatus": input.tradeStatus }),
				},
			},
			{ returnDocument: "after", session }
		).lean<PayoutOrderLean>();
		if (!order) {
			const existing = await findOrder(input.orderId, session);
			if (
				existing.payout?.tradeOfferId !== input.tradeOfferId ||
				existing.payout.state === "sending"
			) {
				throw conflict(
					"PAYOUT_NOT_OPEN",
					"This offer does not belong to the withdrawal"
				);
			}
			return { duplicate: true, state: existing.payout.state };
		}
		await settleUser(
			delivered ? "deliver" : "refund",
			String(order.userId),
			[order],
			session
		);
		return { duplicate: false, state };
	});
}

/** Reasons that prove no offer exists and the player has to fix something. */
const PLAYER_REASONS = new Set(["ESCROW", "TRADE_URL", "CANNOT_TRADE"]);
/** About one offer, not about the withdrawal: a recorded offer goes on. */
const OFFER_REASONS = new Set(["OFFER_REFUSED"]);

/** Keep the offers the bot reported on the order, whatever became of it. */
async function keepOffers(
	orderId: string,
	offerIds: string[],
	session: ClientSession
): Promise<BotPayoutState | null> {
	if (offerIds.length === 0) {
		return null;
	}
	const order = await ExchangeOrderModel.findOneAndUpdate(
		{ _id: orderId, payout: { $exists: true }, type: WITHDRAWAL.type },
		{ $addToSet: { "payout.offerIds": { $each: offerIds } } },
		{ returnDocument: "after", session }
	).lean<PayoutOrderLean>();
	return order?.payout?.state ?? null;
}

/** A release without an open claim: keeps its offers, or repeats the answer. */
async function releaseClosed(
	input: { orderId: string; reason: string },
	offerIds: string[],
	session: ClientSession
): Promise<{ state: BotPayoutState }> {
	const kept = await keepOffers(input.orderId, offerIds, session);
	if (kept) {
		return { state: kept };
	}
	const existing = await findOrder(input.orderId, session);
	if (existing.payout?.reason === input.reason) {
		return { state: existing.payout.state };
	}
	throw conflict("PAYOUT_NOT_OPEN", "This withdrawal has no open claim");
}

/**
 * The bot could not finish a withdrawal. Before an offer existed and because
 * of the player's account: gems and stock back. Everything else (no metal, a
 * picked item the bot no longer has, an unclear send, a trade Steam took back):
 * staff decide. `offerIds` are offers
 * the bot found or made that do not pay it: kept for staff, never a refund.
 */
export function releasePayout(
	input: { offerIds?: string[] | undefined; orderId: string; reason: string },
	now = new Date()
): Promise<{ state: BotPayoutState }> {
	const offerIds = input.offerIds ?? [];
	return withTransaction(async (session) => {
		const refund = offerIds.length === 0 && PLAYER_REASONS.has(input.reason);
		const unsent = refund || OFFER_REASONS.has(input.reason);
		const order = await ExchangeOrderModel.findOneAndUpdate(
			{
				_id: input.orderId,
				...WITHDRAWAL,
				"payout.state": unsent ? "sending" : { $in: ["sending", "sent"] },
			},
			{
				$set: {
					"payout.reason": input.reason,
					"payout.state": refund ? "returned" : "review",
					...(refund ? { handledAt: now, status: "refunded" } : {}),
				},
				...(offerIds.length > 0
					? { $addToSet: { "payout.offerIds": { $each: offerIds } } }
					: {}),
			},
			{ returnDocument: "after", session }
		).lean<PayoutOrderLean>();
		if (!order) {
			return await releaseClosed(input, offerIds, session);
		}
		if (refund) {
			await settleUser("refund", String(order.userId), [order], session);
		}
		return { state: refund ? "returned" : "review" };
	});
}
