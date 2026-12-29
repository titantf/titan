// Items given to the bot for nothing. The server decides: an offer that names
// no order and cannot be a failed attempt to pay one is a gift, everything
// doubtful is declined. A gift never adds gems, credits or Titan+. Its id is
// the trade offer id, so one offer is one donation, also after a restart.
import type {
	BotDonation,
	BotDonationDecision,
	BotDonations,
	BotOfferItem,
} from "@hype/contracts/bot-exchange";
import {
	ExchangeOrderModel,
	KeyPaymentOrderModel,
	KeyTradeOfferModel,
	type KeyTradeOfferState,
	ProfileModel,
	TradeBotDonationModel,
	type TradeBotDonationState,
} from "@hype/db";
import { pageResult, parsePage } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";

import { isDuplicateKey } from "../commerce/errors";
import { getStock } from "../commerce/exchange";
import type { ClientSession, ObjectId } from "../commerce/types";
import { notify } from "../commerce/users";
import { looksLikeOrderCode } from "./code";
import { ORDER_GRACE_MS } from "./config";
import { TradebotError } from "./errors";
import { latestGiftOffer } from "./gift-offers";
import { itemsRequired, orderTerms } from "./products";
import {
	type OrderLean,
	TRADE_STATUS_COMPLETE,
	upsertOfferRecord,
} from "./records";
import { reversalOf } from "./trade-states";

/** An offer made this soon after an order closed may still be meant for it. */
const RECENT_ORDER_MS = 60 * 60_000;

interface DonationItem {
	count: number;
	kind: BotOfferItem["kind"];
	name: string;
}

interface DonationLean {
	_id: string;
	createdAt: Date;
	items: DonationItem[];
	receivedAt?: Date;
	state: TradeBotDonationState;
	steamId: string;
	unpricedItems: number;
	valueCents: number;
}

export interface DonationOffer {
	items: BotOfferItem[];
	message: string;
	partner: string;
	/** When the sender made the offer; the bot can see it much later. */
	sentAt?: Date | undefined;
	tradeOfferId: string;
}

/** Why an offer without a code is no gift after an order that ended this way. */
const CLOSED_REASONS: Partial<Record<OrderLean["status"], string>> = {
	cancelled: "ORDER_CANCELLED",
	expired: "ORDER_EXPIRED",
	failed: "ADMIN_FAILED",
};

const isOrderItems = (order: OrderLean, items: BotOfferItem[]): boolean => {
	const { give } = orderTerms(order);
	return (
		items.length === itemsRequired(order) && items.every((i) => i.kind === give)
	);
};

/** Why the sender's open order forbids taking the offer as a gift. */
function openOrderReason(
	order: OrderLean,
	items: BotOfferItem[],
	now: Date
): string {
	if (order.status === "held") {
		return "ORDER_HELD";
	}
	if (order.status !== "pending") {
		return "ORDER_NOT_PENDING";
	}
	if (order.expiresAt.getTime() + ORDER_GRACE_MS < now.getTime()) {
		return "ORDER_EXPIRED";
	}
	return isOrderItems(order, items) ? "MISSING_CODE" : "WRONG_COUNT";
}

/** Why the offer is not a gift, or null when it is one. */
async function refusal(
	{ items, message, partner, sentAt }: DonationOffer,
	now: Date
): Promise<string | null> {
	const open = await KeyPaymentOrderModel.findOne({
		open: true,
		steamId: partner,
	}).lean<OrderLean>();
	if (open) {
		return openOrderReason(open, items, now);
	}
	if (looksLikeOrderCode(message)) {
		return "ORDER_NOT_FOUND";
	}
	// From the offer, not from this look: after an outage it may have waited for days.
	const since =
		Math.min((sentAt ?? now).getTime(), now.getTime()) - RECENT_ORDER_MS;
	const closed = await KeyPaymentOrderModel.findOne({
		status: { $in: ["cancelled", "expired", "failed"] },
		steamId: partner,
		updatedAt: { $gte: new Date(since) },
	})
		.sort({ updatedAt: -1 })
		.lean<OrderLean>();
	if (closed) {
		return CLOSED_REASONS[closed.status] ?? "ORDER_CANCELLED";
	}
	const profiles = await ProfileModel.find({ steamId: partner }, "userId").lean<
		{ userId: ObjectId }[]
	>();
	const metal = await ExchangeOrderModel.exists({
		status: "awaiting_trade",
		userId: { $in: profiles.map((p) => p.userId) },
	});
	return metal ? "MANUAL_ORDER" : null;
}

/** The answer already given for this offer, or null when it is new. */
async function earlierDecision(
	tradeOfferId: string
): Promise<BotDonationDecision | null> {
	const offer = await KeyTradeOfferModel.findOne({ tradeOfferId }).lean<{
		reason?: string;
		state: KeyTradeOfferState;
	}>();
	if (!offer) {
		return null;
	}
	const donation =
		await TradeBotDonationModel.findById(tradeOfferId).lean<DonationLean>();
	if (donation?.state === "accepting") {
		return { action: "accept" };
	}
	if (donation && donation.state !== "released") {
		return { action: "done" };
	}
	if (offer.state === "claimed" || offer.state === "fulfilled") {
		throw new TradebotError(
			409,
			"OFFER_ALREADY_PROCESSED",
			"This offer belongs to an order"
		);
	}
	return { action: "decline", reason: offer.reason || "ORDER_NOT_FOUND" };
}

/** Same items together; only keys and refined have a price on the site. */
async function countItems(items: BotOfferItem[]) {
	const stock = await getStock();
	const cents = {
		keys: stock.key.priceCents,
		other: 0,
		refined: stock.refined.priceCents,
	};
	const groups = new Map<string, DonationItem>();
	let unpricedItems = 0;
	let valueCents = 0;
	for (const { kind, name } of items) {
		const group = groups.get(`${kind}:${name}`);
		if (group) {
			group.count += 1;
		} else {
			groups.set(`${kind}:${name}`, { count: 1, kind, name });
		}
		valueCents += cents[kind];
		unpricedItems += cents[kind] > 0 ? 0 : 1;
	}
	return { items: [...groups.values()], unpricedItems, valueCents };
}

/**
 * Whether the bot may accept an offer that names no order. "accept" records
 * the gift first, so a bot that stops right after accepting still finds it.
 */
export async function decideDonation(
	offer: DonationOffer,
	now = new Date()
): Promise<BotDonationDecision> {
	const earlier = await earlierDecision(offer.tradeOfferId);
	if (earlier) {
		return earlier;
	}
	const reason = await refusal(offer, now);
	if (reason) {
		return { action: "decline", reason };
	}
	const counted = await countItems(offer.items);
	try {
		await withTransaction(async (session) => {
			await TradeBotDonationModel.create(
				[{ _id: offer.tradeOfferId, ...counted, steamId: offer.partner }],
				{ session }
			);
			await KeyTradeOfferModel.create(
				[
					{
						itemsToReceive: offer.items.length,
						partnerSteamId: offer.partner,
						state: "claimed",
						tradeOfferId: offer.tradeOfferId,
					},
				],
				{ session }
			);
		});
	} catch (error) {
		// The same offer was decided at the same moment: that decision counts.
		const winner = isDuplicateKey(error)
			? await earlierDecision(offer.tradeOfferId)
			: null;
		if (!winner) {
			throw error;
		}
		return winner;
	}
	return { action: "accept" };
}

const itemsLine = (items: DonationItem[]): string => {
	const total = items.reduce((sum, i) => sum + i.count, 0);
	const [first] = items;
	return first && items.length === 1
		? `${first.count} x ${first.name}`
		: `${total} items`;
};

/** Tell the donor, when the SteamID has an account here. */
async function tellDonor(
	row: DonationLean,
	text: { message: string; title: string; type: string },
	session: ClientSession
): Promise<void> {
	const profile = await ProfileModel.findOne(
		{ steamId: row.steamId },
		"userId",
		{ session }
	).lean<{ userId: ObjectId }>();
	if (profile) {
		await notify(
			{
				...text,
				payload: { href: "/bank", tradeOfferId: row._id },
				recipientId: profile.userId,
			},
			session
		);
	}
}

/** The gift arrived (complete Steam trade): recorded once, replays change nothing. */
export function completeDonation(
	input: { receivedAt: Date; tradeId: string; tradeOfferId: string },
	now = new Date()
): Promise<{ duplicate: boolean }> {
	return withTransaction(async (session) => {
		const row = await TradeBotDonationModel.findOneAndUpdate(
			{ _id: input.tradeOfferId, state: "accepting" },
			{
				$set: {
					receivedAt: input.receivedAt,
					state: "received",
					tradeId: input.tradeId,
					tradeStatus: TRADE_STATUS_COMPLETE,
					verifiedAt: now,
				},
			},
			{ returnDocument: "after", session }
		).lean<DonationLean>();
		if (!row) {
			const existing = await TradeBotDonationModel.findById(
				input.tradeOfferId,
				null,
				{ session }
			).lean<DonationLean>();
			if (!existing || existing.state === "released") {
				throw new TradebotError(
					existing ? 409 : 404,
					existing ? "DONATION_RELEASED" : "DONATION_NOT_FOUND",
					existing ? "This donation was released" : "Donation not found"
				);
			}
			return { duplicate: true };
		}
		await upsertOfferRecord(
			{
				partner: row.steamId,
				state: "fulfilled",
				tradeOfferId: input.tradeOfferId,
			},
			session
		);
		await tellDonor(
			row,
			{
				message: `The bot received ${itemsLine(row.items)} from you. Thank you for the donation.`,
				title: "Donation received",
				type: "tradebot.donation",
			},
			session
		);
		return { duplicate: false };
	});
}

/** The gift did not arrive (offer withdrawn, trade failed or expired). */
export function releaseDonation(input: {
	reason: string;
	tradeOfferId: string;
}): Promise<{ released: boolean }> {
	return withTransaction(async (session) => {
		const row = await TradeBotDonationModel.findOneAndUpdate(
			{ _id: input.tradeOfferId, state: "accepting" },
			{ $set: { state: "released" } },
			{ returnDocument: "after", session }
		).lean<DonationLean>();
		if (!row) {
			return { released: false };
		}
		await upsertOfferRecord(
			{
				partner: row.steamId,
				reason: input.reason,
				state: "released",
				tradeOfferId: input.tradeOfferId,
			},
			session
		);
		return { released: true };
	});
}

/** Gifts the bot may have accepted but not reported yet (read after a restart). */
export async function listPendingDonations(limit = 100) {
	const rows = await TradeBotDonationModel.find({ state: "accepting" })
		.sort({ createdAt: 1 })
		.limit(limit)
		.lean<DonationLean[]>();
	return rows.map((d) => ({
		createdAt: d.createdAt.toISOString(),
		partner: d.steamId,
		tradeOfferId: d._id,
	}));
}

/** Later trade status and offer state of a gift; null when the offer is no gift. */
export function recordDonationStatus(
	input: {
		offerState?: number | undefined;
		tradeOfferId: string;
		tradeStatus: number;
	},
	now = new Date()
): Promise<{ reversed: boolean } | null> {
	return withTransaction(async (session) => {
		const reversed = reversalOf(input) !== null;
		const before = await TradeBotDonationModel.findOneAndUpdate(
			{ _id: input.tradeOfferId, state: { $in: ["received", "reversed"] } },
			{
				$set: {
					tradeStatus: input.tradeStatus,
					verifiedAt: now,
					...(reversed ? { state: "reversed" } : {}),
				},
			},
			{ returnDocument: "before", session }
		).lean<DonationLean>();
		if (!before) {
			return null;
		}
		if (reversed && before.state === "received") {
			await tellDonor(
				before,
				{
					message: `Steam reversed your donation of ${itemsLine(before.items)}, so it no longer counts.`,
					title: "Donation reversed",
					type: "tradebot.donation_reversed",
				},
				session
			);
		}
		return { reversed };
	});
}

/* ---------------------------------- lists --------------------------------- */

const SHOWN = { state: { $in: ["received", "reversed"] } } as const;

const serializeDonation = (d: DonationLean): BotDonation => ({
	at: (d.receivedAt ?? d.createdAt).toISOString(),
	id: d._id,
	items: d.items.map(({ count, name }) => ({ count, name })),
	reversed: d.state === "reversed",
	unpricedItems: d.unpricedItems,
	valueCents: d.valueCents,
});

/** What this player gave, newest first; the totals leave reversed gifts out. */
export async function listDonations(
	userId: string,
	limit = 20,
	now = new Date()
): Promise<BotDonations> {
	const profile = await ProfileModel.findOne({ userId }, "steamId").lean<{
		steamId?: string;
	}>();
	if (!profile?.steamId) {
		return { items: [], latest: null, total: 0, valueCents: 0 };
	}
	const { steamId } = profile;
	const [rows, totals, latest] = await Promise.all([
		TradeBotDonationModel.find({ ...SHOWN, steamId })
			.sort({ receivedAt: -1 })
			.limit(limit)
			.lean<DonationLean[]>(),
		TradeBotDonationModel.aggregate<{ total: number; valueCents: number }>([
			{ $match: { state: "received", steamId } },
			{
				$group: {
					_id: null,
					total: { $sum: 1 },
					valueCents: { $sum: "$valueCents" },
				},
			},
		]),
		latestGiftOffer(steamId, now, RECENT_ORDER_MS),
	]);
	return {
		items: rows.map(serializeDonation),
		latest,
		total: totals[0]?.total ?? 0,
		valueCents: totals[0]?.valueCents ?? 0,
	};
}

/** Staff list of every gift, with the donor's name when they have an account. */
export async function adminListDonations(query: {
	limit?: number | undefined;
	page?: number | undefined;
}) {
	const { limit, page, skip } = parsePage(query);
	const [rows, total] = await Promise.all([
		TradeBotDonationModel.find(SHOWN)
			.sort({ receivedAt: -1 })
			.skip(skip)
			.limit(limit)
			.lean<DonationLean[]>(),
		TradeBotDonationModel.countDocuments(SHOWN),
	]);
	const profiles = await ProfileModel.find(
		{ steamId: { $in: rows.map((d) => d.steamId) } },
		"steamId name userId"
	).lean<{ name?: string; steamId: string; userId: unknown }[]>();
	const donors = new Map(
		profiles.map(({ name, steamId, userId }) => [
			steamId,
			{ name: name ?? "", userId: String(userId) },
		])
	);
	return pageResult(
		rows.map((d) => ({
			...serializeDonation(d),
			name: donors.get(d.steamId)?.name ?? "",
			steamId: d.steamId,
			userId: donors.get(d.steamId)?.userId ?? null,
		})),
		total,
		{ limit, page }
	);
}
