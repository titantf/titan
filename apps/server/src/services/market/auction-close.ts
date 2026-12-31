// How an auction ends (#535): sold to the highest bidder, without a bid, or
// called off. Every end is one transaction that is conditional on the auction
// still being active, so a repeated or a second close moves nothing.
//
// Called off means nobody wins: the leading bid goes back to its bidder and
// the item to its seller. That happens when the seller or the leader may not
// trade at the end, when staff took the item off the Marketplace meanwhile,
// when a held weapon is far more worn than at the leading bid, and when one of
// the two is banned for good (./ban-cleanup.ts).
//
// An auction of Titan itself (#244) holds no item. Its winner's copy is made
// here, in the transaction that ends the auction, and the bid they paid goes to
// nobody: the credits leave circulation, as in the shop. Without a winner
// nothing is made and nothing has to go back.
import { MarketAuctionModel, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { TEST_VIA } from "../core/test-accounts";
import { awardHeldItems, grantItems, releaseHeldItems } from "../inventory";
import {
	type AuctionLean,
	isPlayerAuction,
	type PlayerAuction,
} from "./auction-views";
import {
	dollars,
	itemLabel,
	loadItemViews,
	type NotifyInput,
	notify,
	type ObjectId,
	type Session,
} from "./common";
import { heldWear } from "./sale-wear";
import { afterItemWrite, paySeller, recordSale } from "./settlement";
import { marketBlockReason } from "./tradable";
import { farMoreWorn } from "./trade-agreed";
import { transferBlocked } from "./transfer-guard";

/** Type of the wallet entries' reference. */
export const AUCTION_REF = "MarketAuction";
/** The hold of the auctioned item (services/inventory/holds.ts). */
export const auctionHold = (auctionId: ObjectId) => ({
	refId: auctionId,
	refType: "Auction",
});

/** Where the parts of an auction notification lead. */
export const auctionPayload = (auctionId: ObjectId) => ({
	auctionId: String(auctionId),
	href: `/market/auctions/${String(auctionId)}`,
});

export const auctionLabel = async (
	auction: Pick<AuctionLean, "itemId">,
	session: Session
): Promise<string> => {
	const items = await loadItemViews([auction.itemId], session);
	return itemLabel(items.get(String(auction.itemId)));
};

/**
 * The one update that ends an auction: only while it is active and has exactly
 * the bids that were read. Null when it changed since.
 */
const endAuction = (
	auction: AuctionLean,
	set: Record<string, unknown>,
	now: Date,
	session: Session
) =>
	MarketAuctionModel.findOneAndUpdate(
		{ _id: auction._id, bidCount: auction.bidCount, status: "active" },
		{
			$set: {
				...set,
				closedAt: now,
				// Ended early: the clock on every page stops now.
				endsAt: auction.endsAt < now ? auction.endsAt : now,
			},
		},
		{ returnDocument: "after", session }
	).lean<AuctionLean>();

/** The item goes back into the seller's inventory, once. */
async function returnItem(
	auction: PlayerAuction,
	session: Session
): Promise<void> {
	const returned = await releaseHeldItems(auctionHold(auction._id), session, {
		ids: [auction.heldItemId],
		userId: auction.sellerId,
	});
	if (returned !== 1) {
		throw new Error(`Auction ${String(auction._id)} does not hold its item`);
	}
}

interface Winner {
	/** Their bid, in cents: it was taken from them when they placed it. */
	bid: number;
	userId: ObjectId;
}

const wonNote = (
	auction: AuctionLean,
	label: string,
	{ bid, userId }: Winner
): NotifyInput => ({
	category: "market",
	message: `You won ${label} with your bid of ${dollars(bid)}. It is in your inventory.`,
	payload: auctionPayload(auction._id),
	recipientId: userId,
	title: "Auction Won",
	type: "market.auction.won",
});

/**
 * Titan's own auction: one new copy for the winner. Nobody is paid. No row in
 * the sales ledger either: that is what players pay each other, and prices
 * and price caps are read from it.
 */
async function grantFromHouse(
	auction: AuctionLean,
	winner: Winner,
	session: Session
): Promise<void> {
	const rows = await grantItems(
		{ steamId: auction.leaderSteamId ?? "", userId: winner.userId },
		auction.itemId,
		1,
		session,
		{
			cause: {
				origin: "shop",
				ref: { id: auction._id, type: AUCTION_REF },
			},
			// What the shop pays for it later is a share of this, not of the price.
			paidPrice: winner.bid,
		}
	);
	if (rows.length !== 1) {
		throw new Error(`Auction ${String(auction._id)} did not grant its item`);
	}
}

/**
 * Sell to the leading bidder: the item to them, their held bid to the seller
 * less the market's fee, one row in the sales ledger. The caller has checked
 * that both sides may trade. `boughtOut`: the bid that wins at once, so the
 * winner already knows.
 */
export async function sellToLeader(
	auction: AuctionLean,
	now: Date,
	session: Session,
	boughtOut = false
): Promise<AuctionLean | null> {
	const { currentBid, leaderId } = auction;
	if (!(leaderId && currentBid)) {
		throw new Error(`Auction ${String(auction._id)} has no leader to sell to`);
	}
	const closed = await endAuction(
		auction,
		{ status: "sold", winnerId: leaderId },
		now,
		session
	);
	if (!closed) {
		return null;
	}
	const winner = { bid: currentBid, userId: leaderId };
	if (!isPlayerAuction(auction)) {
		await grantFromHouse(auction, winner, session);
		const label = await auctionLabel(auction, session);
		await notify([wonNote(auction, label, winner)], session);
		return closed;
	}
	const rows = await awardHeldItems(
		auctionHold(auction._id),
		{ steamId: auction.leaderSteamId, userId: leaderId },
		session,
		{
			event: "sold",
			scope: { ids: [auction.heldItemId], userId: auction.sellerId },
			...(auction.test ? { via: TEST_VIA } : {}),
		}
	);
	if (rows.length !== 1) {
		throw new Error(`Auction ${String(auction._id)} does not hold its item`);
	}
	const { fee, net } = await paySeller(auction.sellerId, currentBid, {
		meta: { itemId: String(auction.itemId) },
		reason: "market.auction.sold",
		ref: { id: auction._id, type: AUCTION_REF },
		session,
	});
	if (fee > 0) {
		await MarketAuctionModel.updateOne(
			{ _id: auction._id },
			{ $set: { fee } },
			{ session }
		);
	}
	// The price of a test is not a market price.
	if (!auction.test) {
		await recordSale(
			{
				auctionId: auction._id,
				buyerId: leaderId,
				fee,
				itemId: auction.itemId,
				price: currentBid,
				sellerId: auction.sellerId,
				soldAt: now,
				source: "auction",
			},
			session
		);
	}
	const label = await auctionLabel(auction, session);
	const notes: NotifyInput[] = [
		{
			category: "market",
			message: `Your auction of ${label} sold for ${dollars(currentBid)}. ${dollars(net)} is in your balance.`,
			payload: auctionPayload(auction._id),
			recipientId: auction.sellerId,
			title: "Auction Sold",
			type: "market.auction.sold",
		},
	];
	if (!boughtOut) {
		notes.push(wonNote(auction, label, winner));
	}
	await notify(notes, session);
	return fee > 0 ? { ...closed, fee } : closed;
}

/** The end without a bid: a player's item returns to them. */
async function closeUnsold(
	auction: AuctionLean,
	now: Date,
	session: Session
): Promise<AuctionLean | null> {
	const closed = await endAuction(auction, { status: "unsold" }, now, session);
	if (!closed) {
		return null;
	}
	if (!isPlayerAuction(auction)) {
		return closed;
	}
	await returnItem(auction, session);
	const label = await auctionLabel(auction, session);
	await notify(
		[
			{
				category: "market",
				message: `Nobody bid on ${label}. It is back in your inventory.`,
				payload: auctionPayload(auction._id),
				recipientId: auction.sellerId,
				title: "Auction Ended",
				type: "market.auction.unsold",
			},
		],
		session
	);
	return closed;
}

/**
 * End an auction that nobody wins: the held bid back to the leader, the item
 * back to the seller (an auction of Titan itself holds none). `tell` are the
 * people who get a notification.
 */
export async function callOff(
	auction: AuctionLean,
	tell: "both" | "leader" | "nobody" | "seller",
	now: Date,
	session: Session
): Promise<AuctionLean | null> {
	const closed = await endAuction(
		auction,
		{ status: "cancelled" },
		now,
		session
	);
	if (!closed) {
		return null;
	}
	const { currentBid, leaderId } = auction;
	const player = isPlayerAuction(auction);
	if (leaderId && currentBid) {
		await credit(leaderId, "credits", currentBid, {
			meta: { itemId: String(auction.itemId) },
			reason: player ? "market.auction.refund" : "market.house-auction.refund",
			ref: { id: auction._id, type: AUCTION_REF },
			session,
		});
	}
	if (player) {
		await returnItem(auction, session);
	}
	const label = await auctionLabel(auction, session);
	const base = {
		category: "market" as const,
		payload: auctionPayload(auction._id),
		title: "Auction Cancelled",
		type: "market.auction.cancelled",
	};
	const notes: NotifyInput[] = [];
	if (player && (tell === "both" || tell === "seller")) {
		notes.push({
			...base,
			message: `Your auction of ${label} was cancelled. The item is back in your inventory.`,
			recipientId: auction.sellerId,
		});
	}
	if (leaderId && currentBid && (tell === "both" || tell === "leader")) {
		notes.push({
			...base,
			message: `The auction of ${label} was cancelled. Your bid of ${dollars(currentBid)} is back in your balance.`,
			recipientId: leaderId,
		});
	}
	await notify(notes, session);
	return closed;
}

/**
 * Whether the item and both sides may still change hands at the end. Titan's
 * own auction only needs its item to still exist and a leader who may trade.
 */
async function maySell(
	auction: AuctionLean,
	leaderId: ObjectId,
	now: Date,
	session: Session
): Promise<boolean> {
	const player = isPlayerAuction(auction);
	const leader = { steamId: auction.leaderSteamId ?? null, userId: leaderId };
	const blocked = await transferBlocked(
		player
			? [
					{ steamId: auction.sellerSteamId ?? null, userId: auction.sellerId },
					leader,
				]
			: [leader],
		now,
		session
	);
	if (blocked.some(Boolean)) {
		return false;
	}
	const def = await StoreItemModel.findById(auction.itemId, null, {
		session,
	}).lean();
	if (def === null || (player && marketBlockReason(def) !== null)) {
		return false;
	}
	const wear = await heldWear(auction.heldItemId, session);
	return !farMoreWorn(auction.leaderWear, wear);
}

/**
 * Close one auction whose time is up, in its own transaction. Null when it is
 * closed already or a late bid moved its end.
 */
export function closeAuction(
	auctionId: ObjectId,
	now: Date
): Promise<AuctionLean | null> {
	return afterItemWrite(
		withTransaction(
			async (session) => {
				const auction = await MarketAuctionModel.findOne(
					{ _id: auctionId, endsAt: { $lte: now }, status: "active" },
					null,
					{ session }
				).lean<AuctionLean>();
				if (!auction) {
					return null;
				}
				if (!auction.leaderId) {
					return await closeUnsold(auction, now, session);
				}
				return (await maySell(auction, auction.leaderId, now, session))
					? await sellToLeader(auction, now, session)
					: await callOff(auction, "both", now, session);
			},
			{ maxRetries: 30 }
		),
		(closed) => closed?.itemId
	);
}

export interface CloseResult {
	cancelled: number;
	/** Auctions that could not be closed; the next run tries them again. */
	failed: { error: string; id: string }[];
	sold: number;
	unsold: number;
}

/**
 * Job: close every auction whose time is up. One that fails does not hold up
 * the others.
 */
export async function closeDueAuctions(
	now = new Date(),
	batch = 200
): Promise<CloseResult> {
	const result: CloseResult = { cancelled: 0, failed: [], sold: 0, unsold: 0 };
	let after: ObjectId | null = null;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: batched sweep
		const due: { _id: ObjectId }[] = await MarketAuctionModel.find(
			{
				endsAt: { $lte: now },
				status: "active",
				...(after ? { _id: { $gt: after } } : {}),
			},
			{ _id: 1 }
		)
			.sort({ _id: 1 })
			.limit(batch)
			.lean<{ _id: ObjectId }[]>();
		for (const { _id } of due) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one small transaction per auction keeps the sweep idempotent
				const closed = await closeAuction(_id, now);
				// Counted after the commit: a retried transaction counts once.
				if (closed && closed.status !== "active") {
					result[closed.status] += 1;
				}
			} catch (error) {
				result.failed.push({
					error: error instanceof Error ? error.message : String(error),
					id: String(_id),
				});
			}
		}
		if (due.length < batch) {
			return result;
		}
		after = due.at(-1)?._id ?? null;
	}
}

/**
 * A permanent ban, in its transaction: every running auction the player
 * started or leads is called off. The other side is told. Returns the count.
 */
export async function cancelAuctionsOnBan(
	userId: ObjectId,
	now: Date,
	session: Session
): Promise<number> {
	const running = await MarketAuctionModel.find(
		{ $or: [{ sellerId: userId }, { leaderId: userId }], status: "active" },
		null,
		{ session }
	).lean<AuctionLean[]>();
	let cancelled = 0;
	for (const auction of running) {
		const tell = auction.sellerId?.equals(userId) ? "leader" : "seller";
		// biome-ignore lint/performance/noAwaitInLoops: sequential writes on one transaction session
		if (await callOff(auction, tell, now, session)) {
			cancelled += 1;
		}
	}
	return cancelled;
}
