// Withdrawals by the bot, the staff's side: hand one over, take it back, and
// the list in the admin.
import type { BotPayoutList } from "@hype/contracts/bot-exchange";
import type { MetalLookup } from "@hype/contracts/withdrawal-requirements";
import { ExchangeOrderModel } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { orderDate } from "../commerce/exchange";
import { isItemOrder, serializeOrderItems } from "../commerce/item-order";
import { itemsOpen, PAYOUTS_NOT_BEFORE, type TradebotConfig } from "./config";
import { TradebotError } from "./errors";
import {
	isLookupTooEarly,
	metalTradesBehind,
	recordLookup,
} from "./metal-lookups";
import {
	assertNotOwn,
	assertOpen,
	conflict,
	findOrder,
	isOwn,
	noEndSince,
	orderValue,
	PAYOUT_SENDING_MAX_MS,
	type PayoutOrderLean,
	payoutTarget,
	STEAM_TRY_MAX_AGE_MS,
	sendingAllowed,
	steamWaitSince,
	WITHDRAWAL,
	withoutEnd,
} from "./payout-order";
import { payoutPlayers } from "./payout-players";
import { missingRequirements, nextApproved } from "./payout-requirements";
import {
	APPROVABLE,
	isApprovable,
	needsSteamCheck,
	payoutOfferIds,
} from "./payout-review";
import { sentToday } from "./payouts";

/** Picked items have a switch of their own (./config). */
const takesKind = (order: PayoutOrderLean, config: TradebotConfig): boolean =>
	itemsOpen(config) || !isItemOrder(order);

/**
 * Staff hand one withdrawal to the bot, never their own. Again from review only
 * when the bot stopped before it made an offer (./payout-review); every other
 * one is closed by hand. `lookup` is what Steam showed about metal trades that
 * staff confirmed by hand (./metal-lookups): needed when there is one.
 */
export async function approvePayout(
	orderId: string,
	actor: StaffActor,
	config: TradebotConfig,
	now = new Date(),
	lookup: MetalLookup = {}
): Promise<{ approved: boolean }> {
	await assertOpen(config, now);
	return await withTransaction(async (session) => {
		const order = await findOrder(orderId, session);
		assertNotOwn([order], actor.id);
		if (order.payout?.state === "approved") {
			return { approved: true };
		}
		if (!takesKind(order, config)) {
			throw new TradebotError(
				503,
				"PAYOUTS_OFF",
				"The bot does not deliver items right now"
			);
		}
		const { items, refined, steamId } = await payoutTarget(
			order,
			config,
			session
		);
		const lookedUp = await recordLookup([order], lookup, actor, now, session);
		const content = items ? `${items.length} items` : `${refined} refined`;
		const { modifiedCount } = await ExchangeOrderModel.updateOne(
			{ _id: order._id, ...WITHDRAWAL, ...APPROVABLE },
			{
				$set: {
					payout: {
						approvedAt: now,
						approvedById: actor.id,
						// The daily limit keeps counting an earlier claim.
						...(order.payout?.claimedAt
							? { claimedAt: order.payout.claimedAt }
							: {}),
						state: "approved",
					},
				},
			},
			{ session }
		);
		if (modifiedCount !== 1) {
			throw conflict(
				"PAYOUT_NOT_OPEN",
				"This withdrawal is closed, or the bot may have made an offer for it. Finish it by hand."
			);
		}
		await logStaffAction(
			actor,
			`approved withdrawal ${orderId} for the trade bot (${content} to ${steamId})${lookedUp}`,
			{ session }
		);
		return { approved: true };
	});
}

/**
 * Take a withdrawal back from the bot. Before the claim it returns to the
 * staff queue. A claim that has no offer id after ten minutes goes to review,
 * and so does an accepted offer whose trade has no end after a day: staff must
 * look at the bot's sent offers on Steam before they act on it.
 */
export function takeBackPayout(
	orderId: string,
	actor: StaffActor,
	now = new Date()
): Promise<{ state: "none" | "review" }> {
	return withTransaction(async (session) => {
		const back = await ExchangeOrderModel.updateOne(
			{ _id: orderId, ...WITHDRAWAL, "payout.state": "approved" },
			{ $unset: { payout: "" } },
			{ session }
		);
		const stale =
			back.modifiedCount === 1
				? back
				: await ExchangeOrderModel.updateOne(
						{
							_id: orderId,
							...WITHDRAWAL,
							$or: [
								{
									"payout.claimedAt": {
										$lt: new Date(now.getTime() - PAYOUT_SENDING_MAX_MS),
									},
									"payout.state": "sending",
								},
								withoutEnd(now),
							],
						},
						{ $set: { "payout.reason": "STAFF", "payout.state": "review" } },
						{ session }
					);
		if (stale.modifiedCount !== 1) {
			throw conflict(
				"PAYOUT_BUSY",
				"The bot is working on this withdrawal. Wait for it to finish."
			);
		}
		const state = back.modifiedCount === 1 ? "none" : "review";
		await logStaffAction(
			actor,
			`took withdrawal ${orderId} back from the trade bot${state === "review" ? " for review" : ""}`,
			{ session }
		);
		return { state };
	});
}

/**
 * What staff may still have to act on is listed however old it is: an open
 * withdrawal, and a delivery that Steam reversed weeks later.
 */
async function olderForStaff(
	latest: PayoutOrderLean[],
	limit: number
): Promise<PayoutOrderLean[]> {
	const last = latest.at(-1);
	if (!last || latest.length < limit) {
		return [];
	}
	return await ExchangeOrderModel.find({
		$or: [
			{ status: "pending" },
			{ "payout.state": "reversed", "payout.tradeOfferId": { $gt: "" } },
		],
		_id: { $lt: last._id },
		type: WITHDRAWAL.type,
	})
		.sort({ _id: -1 })
		.limit(limit)
		.lean<PayoutOrderLean[]>();
}

/** Open withdrawals, the latest ones the bot handled, and every reversed one. */
export async function adminListPayouts(
	config: TradebotConfig,
	now = new Date(),
	viewerId?: string,
	limit = 100
): Promise<BotPayoutList> {
	const latest = await ExchangeOrderModel.find({
		$or: [{ status: "pending" }, { payout: { $exists: true } }],
		type: WITHDRAWAL.type,
	})
		.sort({ _id: -1 })
		.limit(limit)
		.lean<PayoutOrderLean[]>();
	const rows = [...latest, ...(await olderForStaff(latest, limit))];
	const [enabled, playerOf, missingOf, tradesOf] = await Promise.all([
		sendingAllowed(config, now),
		payoutPlayers(rows, now),
		missingRequirements(rows, now),
		metalTradesBehind(rows.filter((r) => r.status === "pending")),
	]);
	const metalTradesOf = (r: PayoutOrderLean) =>
		r.status === "pending" ? tradesOf(r) : [];
	return {
		enabled,
		items: rows.map((r) => ({
			...playerOf(r),
			approvedAt: isoOrNull(r.payout?.approvedAt),
			canApprove:
				r.status === "pending" &&
				isApprovable(r.payout) &&
				takesKind(r, config) &&
				!isOwn(r, viewerId) &&
				!isLookupTooEarly(metalTradesOf(r), now),
			date: orderDate(r).toISOString(),
			id: String(r._id),
			items: serializeOrderItems(r),
			metalTrades: metalTradesOf(r),
			...missingOf(r._id),
			noEndSince: isoOrNull(noEndSince(r.payout, now)),
			offerIds: payoutOfferIds(r.payout),
			reason: r.payout?.reason ?? null,
			refined: isItemOrder(r)
				? Math.round(orderValue(r) * 100) / 100
				: Math.floor(orderValue(r)),
			state: r.payout?.state ?? null,
			steamCheck: r.payout?.state === "review" && needsSteamCheck(r.payout),
			steamId: r.steamId ?? "",
			steamWaitSince: isoOrNull(steamWaitSince(r.payout, now)),
			tradeOfferId: r.payout?.tradeOfferId ?? null,
			userId: String(r.userId),
		})),
		maxRefined: config.payouts.maxRefined,
		notBefore: PAYOUTS_NOT_BEFORE.toISOString(),
	};
}

/** Steam is often away for a few minutes; after this long staff should know. */
export const STEAM_WAIT_MAX_MS = 30 * 60_000;

/**
 * Approved withdrawals the bot cannot take because Steam has not answered about
 * the player's bans for a long time. The whole line stands still behind one.
 * Only while the bot keeps asking: without a recent try it is not Steam.
 */
export const countPayoutsWaitingForSteam = async (
	config: TradebotConfig,
	now = new Date()
): Promise<number> =>
	(await sendingAllowed(config, now))
		? await ExchangeOrderModel.countDocuments({
				...WITHDRAWAL,
				"payout.state": "approved",
				"payout.steamWaitSince": {
					$lte: new Date(now.getTime() - STEAM_WAIT_MAX_MS),
				},
				"payout.steamWaitTriedAt": {
					$gt: new Date(now.getTime() - STEAM_TRY_MAX_AGE_MS),
				},
			})
		: 0;

/** The bot takes one a minute; a line that stands still this long is broken. */
export const PAYOUT_LINE_MAX_MS = 60 * 60_000;

/**
 * Since when the next withdrawal was approved, when the bot could have taken it
 * for a long time and took none: it is away, or cannot read its own items. null
 * while the line moves, one is on its way, or the day had no room for it.
 * A wait for Steam has its own message (above).
 */
export async function payoutLineStuckSince(
	config: TradebotConfig,
	now = new Date()
): Promise<Date | null> {
	if (!(await sendingAllowed(config, now))) {
		return null;
	}
	const next = await nextApproved(itemsOpen(config));
	const approvedAt = next?.payout?.approvedAt;
	const longAgo = new Date(now.getTime() - PAYOUT_LINE_MAX_MS);
	if (
		!(next && approvedAt) ||
		approvedAt > longAgo ||
		steamWaitSince(next.payout, now)
	) {
		return null;
	}
	const moving = await ExchangeOrderModel.exists({
		$or: [
			{ "payout.claimedAt": { $gt: longAgo } },
			{ "payout.state": "sending" },
		],
		type: WITHDRAWAL.type,
	});
	// Room an hour ago is room now: nothing was taken since.
	const taken = moving ? 0 : await sentToday(longAgo, next._id);
	return moving || taken + orderValue(next) > config.payouts.dailyRefined
		? null
		: approvedAt;
}

/** Accepted by the player a day ago or more, and Steam shows no end of the trade. */
export async function payoutsWithoutEnd(now = new Date()): Promise<string[]> {
	const rows = await ExchangeOrderModel.find(
		{ ...WITHDRAWAL, ...withoutEnd(now) },
		{ _id: 1 }
	).lean<Pick<PayoutOrderLean, "_id">[]>();
	return rows.map((r) => String(r._id));
}

/** Withdrawals waiting for a person: in review, or claimed and never sent. */
export const countPayoutsForStaff = (now = new Date()): Promise<number> =>
	ExchangeOrderModel.countDocuments({
		$or: [
			{ "payout.state": "review" },
			{
				"payout.claimedAt": {
					$lt: new Date(now.getTime() - PAYOUT_SENDING_MAX_MS),
				},
				"payout.state": "sending",
			},
		],
		status: "pending",
	});
