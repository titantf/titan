// What a ban closes on the Marketplace, in the ban's own transaction.
//
// Every ban (website or in game, timed or permanent) cancels the player's
// pending trade offers in both directions: an offer sent before the ban can
// not be accepted after it, and a live trade ends. A permanent ban also takes down what the player
// has open (listings, auctions, buy orders, trade posts, bundles, and the TF2
// listings and orders of the Outpost) and gives
// back what those hold: listed, auctioned and boxed items return to the
// inventory, escrowed credits to the balance. An auction the player leads is
// called off too: nobody is paid with the credits of a banned account. A timed
// ban leaves them up; nobody can take them while it lasts (./transfer-guard.ts).
import {
	MarketBuyOrderModel,
	MarketListingModel,
	MysteryboxItemModel,
	MysteryboxModel,
	TradeOfferModel,
	TradePostModel,
} from "@hype/db";

import { moveFromMarket, releaseHeldItems } from "../inventory";
import { closePostsOfOwners } from "../tf2/trading/moderation/ban-posts";
import { cancelAuctionsOnBan } from "./auction-close";
import type { OrderLean } from "./buy-order-views";
import { closeOrder } from "./buy-orders";
import {
	dollars,
	type Id,
	notify,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import type { ListingLean } from "./listing-views";
import { closeLiveTradesOnBan } from "./live-trade-close";
import type { BoxLean } from "./mysterybox-list";
import { boxRef } from "./mysteryboxes";
import { clearItemCaches } from "./settlement";
import { closeUpdate } from "./trade-post-close";
import { type OfferLean, tradeRef } from "./trade-views";

export interface BanCleanup {
	/** Auctions the player started or led. */
	auctions: number;
	buyOrders: number;
	listings: number;
	/** Live trades the player sat at. */
	liveTrades: number;
	mysteryBoxes: number;
	offers: number;
	/** Trade posts, and TF2 listings and orders. */
	posts: number;
	/** Buy order escrow returned to the banned player's credits, in cents. */
	refunded: number;
}

export interface BanCleanupInput {
	now: Date;
	/** Permanent bans also take down listings, auctions, buy orders, posts and boxes. */
	permanent: boolean;
	session: Session;
	/** The staff member who banned, stored on the closed trade posts. */
	staffId?: Id | null;
	target: { steamId: string | null; userId: Id };
}

type PendingOffer = Pick<
	OfferLean,
	"_id" | "legacyId" | "partnerId" | "senderId"
>;

/** Cancel every pending offer the player sent or received; tell the other side. */
async function cancelOffers(
	userId: ObjectId,
	now: Date,
	session: Session
): Promise<number> {
	const pending = await TradeOfferModel.find(
		{ $or: [{ senderId: userId }, { partnerId: userId }], status: "pending" },
		{ legacyId: 1, partnerId: 1, senderId: 1 },
		{ session }
	).lean<PendingOffer[]>();
	if (pending.length === 0) {
		return 0;
	}
	await TradeOfferModel.updateMany(
		{ _id: { $in: pending.map((o) => o._id) }, status: "pending" },
		{ $set: { endedAt: now, status: "cancelled" } },
		{ session }
	);
	await notify(
		pending.map((offer) => ({
			category: "trading" as const,
			message: "This trade offer was cancelled.",
			payload: { tradeId: String(offer._id) },
			recipientId: offer.senderId.equals(userId)
				? offer.partnerId
				: offer.senderId,
			title: `Trade Offer #${tradeRef(offer)}`,
			type: "trade.cancelled",
		})),
		session
	);
	return pending.length;
}

/** Unlist every active listing; each item returns to the seller's inventory. */
async function removeListings(
	target: { steamId: string | null; userId: ObjectId },
	now: Date,
	session: Session
): Promise<number> {
	const active = await MarketListingModel.find(
		{ sellerId: target.userId, status: "active" },
		{ _id: 1 },
		{ session }
	).lean<{ _id: ObjectId }[]>();
	let removed = 0;
	for (const { _id } of active) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential writes on one transaction session
		const listing = await MarketListingModel.findOneAndUpdate(
			{ _id, status: "active" },
			{ $set: { closedAt: now, status: "removed" } },
			{ returnDocument: "before", session }
		).lean<ListingLean>();
		if (listing) {
			await moveFromMarket(listing, target, "unlisted", session);
			removed += 1;
		}
	}
	return removed;
}

/** Close every open buy order; what it still holds returns to the balance. */
async function closeBuyOrders(
	userId: ObjectId,
	now: Date,
	session: Session
): Promise<{ closed: number; refunded: number }> {
	const open = await MarketBuyOrderModel.find(
		{ status: "open", userId },
		null,
		{ session }
	).lean<OrderLean[]>();
	let closed = 0;
	let refunded = 0;
	for (const order of open) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential writes on one transaction session
		const done = await closeOrder(order, "cancelled", now, session);
		if (done) {
			closed += 1;
			refunded += done.refunded ?? 0;
		}
	}
	return { closed, refunded };
}

/** Cancel every unsold bundle; its items return to the seller's inventory. */
async function cancelBoxes(
	userId: ObjectId,
	now: Date,
	session: Session
): Promise<number> {
	const active = await MysteryboxModel.find(
		{ sellerId: userId, status: "active" },
		{ _id: 1 },
		{ session }
	).lean<{ _id: ObjectId }[]>();
	let cancelled = 0;
	for (const { _id } of active) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential writes on one transaction session
		const box = await MysteryboxModel.findOneAndUpdate(
			{ _id, status: "active" },
			{ $set: { closedAt: now, status: "cancelled" } },
			{ returnDocument: "before", session }
		).lean<BoxLean>();
		if (!box) {
			continue;
		}
		const rows = await MysteryboxItemModel.find(
			{ boxId: box._id },
			{ bankItemId: 1 },
			{ session }
		).lean();
		await releaseHeldItems(boxRef(box._id), session, {
			ids: rows.map((r) => r.bankItemId),
			userId: box.sellerId,
		});
		cancelled += 1;
	}
	return cancelled;
}

/**
 * Close the banned player's open trading, inside the ban's transaction.
 * Returns what was closed, for the staff audit entry of the ban.
 */
export async function closeTradingOnBan(
	input: BanCleanupInput
): Promise<BanCleanup> {
	const { now, session } = input;
	const userId = toObjectId(input.target.userId);
	const result: BanCleanup = {
		auctions: 0,
		buyOrders: 0,
		listings: 0,
		liveTrades: await closeLiveTradesOnBan(userId, now, session),
		mysteryBoxes: 0,
		offers: await cancelOffers(userId, now, session),
		posts: 0,
		refunded: 0,
	};
	if (!input.permanent) {
		return result;
	}
	result.listings = await removeListings(
		{ steamId: input.target.steamId, userId },
		now,
		session
	);
	const orders = await closeBuyOrders(userId, now, session);
	result.buyOrders = orders.closed;
	result.refunded = orders.refunded;
	const posts = await TradePostModel.updateMany(
		{ status: "open", userId },
		closeUpdate("staff", now, {
			...(input.staffId ? { closedById: toObjectId(input.staffId) } : {}),
			staffReason: "Account banned",
		}),
		{ session }
	);
	const tf2Posts = await closePostsOfOwners([userId], now, session);
	result.posts = posts.modifiedCount + tf2Posts;
	result.mysteryBoxes = await cancelBoxes(userId, now, session);
	result.auctions = await cancelAuctionsOnBan(userId, now, session);
	return result;
}

const count = (n: number, one: string, many = `${one}s`) =>
	`${n} ${n === 1 ? one : many}`;

/** " [closed: 2 trade offers, 1 listing]" for the ban's audit entry ("" when nothing). */
export function banCleanupNote(c: BanCleanup): string {
	const parts = [
		c.offers > 0 ? count(c.offers, "trade offer") : "",
		c.liveTrades > 0 ? count(c.liveTrades, "live trade") : "",
		c.listings > 0 ? count(c.listings, "listing") : "",
		c.buyOrders > 0
			? `${count(c.buyOrders, "buy order")} (${dollars(c.refunded)} returned)`
			: "",
		c.posts > 0 ? count(c.posts, "trade post") : "",
		c.mysteryBoxes > 0 ? count(c.mysteryBoxes, "bundle") : "",
		c.auctions > 0 ? count(c.auctions, "auction") : "",
	].filter(Boolean);
	return parts.length > 0 ? ` [closed: ${parts.join(", ")}]` : "";
}

/** After the ban committed: cached Marketplace reads no longer show what was closed. */
export function afterBanCleanup(c: BanCleanup): void {
	if (c.listings > 0 || c.buyOrders > 0) {
		clearItemCaches(null);
	}
}
