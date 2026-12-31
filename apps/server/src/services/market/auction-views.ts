// Read side of the auction house (#535): the list of running auctions with the
// viewer's own ones, and one auction with its bids.
//
// Bidders have no names: everybody sees a number per auction, the viewer reads
// which bids are theirs, and only the seller and the winner see who won. An
// auction of Titan itself (#244, ./house-auctions.ts) has no seller; the staff
// member who put it up reads as its seller in `viewer`, so no page offers them
// a bid.
import type { AuctionStatus } from "@hype/contracts/auction-rules";
import {
	AUCTION_BIDS_LIMIT,
	AUCTION_LIST_LIMIT,
	AUCTION_OWN_DAYS,
	AUCTION_OWN_LIMIT,
	AUCTION_UPCOMING_LIMIT,
	type Auction,
	type AuctionBid,
	type AuctionDetail,
	type AuctionList,
} from "@hype/contracts/auctions";
import { MarketAuctionBidModel, MarketAuctionModel } from "@hype/db";

import { heldCopies } from "../inventory/item-copies";
import {
	ALL_AUCTION_KINDS,
	type AuctionKinds,
	auctionKindFilter,
} from "./auction-kinds";
import {
	asCopy,
	type Id,
	loadItemViews,
	loadUserSummaries,
	MarketError,
	type ObjectId,
	toObjectId,
	unknownUser,
} from "./common";
import { DAY_MS } from "./price-math";
import { itemSummary } from "./sales";

export interface AuctionLean {
	_id: ObjectId;
	bidCount: number;
	bidderCount: number;
	buyout?: number | null;
	cap?: number | null;
	closedAt?: Date | null;
	/** Titan's own auction: the staff member who put it up. */
	createdById?: ObjectId | null;
	currentBid?: number | null;
	durationMs: number;
	endsAt: Date;
	extensions: number;
	fee?: number | null;
	heldItemId?: ObjectId | null;
	itemId: ObjectId;
	leader?: number | null;
	leaderId?: ObjectId | null;
	leaderSteamId?: string | null;
	leaderWear?: number | null;
	sellerId?: ObjectId | null;
	sellerSteamId?: string | null;
	startedAt: Date;
	startPrice: number;
	status: AuctionStatus;
	/** Between the two test accounts (./auction-kinds.ts). */
	test?: boolean | null;
	winnerId?: ObjectId | null;
}

/** An auction a player started: it holds their item and pays them. */
export type PlayerAuction = AuctionLean & {
	heldItemId: ObjectId;
	sellerId: ObjectId;
};

/** False for an auction of Titan itself: no seller, no held item. */
export const isPlayerAuction = (
	auction: AuctionLean
): auction is PlayerAuction => Boolean(auction.sellerId && auction.heldItemId);

/** Whether `userId` put the auction up, for themselves or for Titan. */
export const startedBy = (
	auction: Pick<AuctionLean, "createdById" | "sellerId">,
	userId: Id
): boolean =>
	String(auction.sellerId ?? auction.createdById ?? "") === String(userId);

interface BidLean {
	_id: ObjectId;
	amount: number;
	at: Date;
	bidder: number;
	extendedTo?: Date | null;
	userId: ObjectId;
}

/** The viewer's highest bid per auction, the newest first. */
type OwnBids = Map<string, number>;

async function ownBids(
	viewerId: Id,
	where: Record<string, unknown>
): Promise<OwnBids> {
	const rows = await MarketAuctionBidModel.aggregate<{
		_id: ObjectId;
		amount: number;
	}>([
		{ $match: { ...where, userId: toObjectId(viewerId) } },
		{
			$group: {
				_id: "$auctionId",
				amount: { $max: "$amount" },
				at: { $max: "$at" },
			},
		},
		{ $sort: { at: -1, _id: -1 } },
	]);
	return new Map(rows.map((row) => [String(row._id), row.amount]));
}

/** `AuctionLean` rows as `viewerId` (null: signed out) sees them. */
export async function toViews(
	auctions: AuctionLean[],
	viewerId: Id | null,
	bids: OwnBids
): Promise<Auction[]> {
	const viewer = viewerId === null ? null : String(viewerId);
	/** The winner's name is only for the two sides of the sale. */
	const winnerOf = (a: AuctionLean) =>
		a.winnerId &&
		viewer !== null &&
		(startedBy(a, viewer) || String(a.winnerId) === viewer)
			? a.winnerId
			: null;
	const [items, copies, users] = await Promise.all([
		loadItemViews(auctions.map((a) => a.itemId)),
		heldCopies(
			auctions.flatMap((a) => (a.heldItemId ? [a.heldItemId] : [])),
			viewerId
		),
		loadUserSummaries(
			auctions
				.flatMap((a) => [a.sellerId, winnerOf(a)])
				.filter((id) => id !== null && id !== undefined)
		),
	]);
	const userOf = (id: ObjectId) => users.get(String(id)) ?? unknownUser(id);
	return auctions.flatMap((a) => {
		const id = String(a._id);
		const item = asCopy(
			items.get(String(a.itemId)),
			a.heldItemId ? copies.get(String(a.heldItemId)) : null
		);
		if (!item) {
			// The item left the catalogue: there is nothing to show or to bid on.
			return [];
		}
		const winner = winnerOf(a);
		return [
			{
				bidCount: a.bidCount,
				bidderCount: a.bidderCount,
				buyout: a.buyout ?? null,
				cap: a.cap ?? null,
				currentBid: a.currentBid ?? null,
				endsAt: a.endsAt.toISOString(),
				extensions: a.extensions,
				id,
				item,
				leader: a.leader ?? null,
				seller: a.sellerId ? userOf(a.sellerId) : null,
				startedAt: a.startedAt.toISOString(),
				startPrice: a.startPrice,
				status: a.status,
				viewer:
					viewer === null
						? null
						: {
								isSeller: startedBy(a, viewer),
								leading: a.leaderId ? String(a.leaderId) === viewer : false,
								myBid: bids.get(id) ?? null,
							},
				winner: winner ? userOf(winner) : null,
			},
		];
	});
}

/** The auctions the viewer started or bid on in the last AUCTION_OWN_DAYS days. */
async function ownAuctions(
	viewerId: Id,
	bids: OwnBids,
	kinds: AuctionKinds,
	now: Date
): Promise<AuctionLean[]> {
	const since = new Date(now.getTime() - AUCTION_OWN_DAYS * DAY_MS);
	const bidOn = [...bids.keys()].slice(0, AUCTION_OWN_LIMIT).map(toObjectId);
	const [started, joined] = await Promise.all([
		MarketAuctionModel.find({
			$and: [
				auctionKindFilter(kinds),
				{ $or: [{ status: "active" }, { endsAt: { $gte: since } }] },
			],
			sellerId: toObjectId(viewerId),
		})
			.sort({ endsAt: -1, _id: -1 })
			.limit(AUCTION_OWN_LIMIT)
			.lean<AuctionLean[]>(),
		bidOn.length === 0
			? []
			: MarketAuctionModel.find({
					$and: [{ _id: { $in: bidOn } }, auctionKindFilter(kinds)],
				}).lean<AuctionLean[]>(),
	]);
	return [...started, ...joined];
}

/**
 * Running auctions, the next to end first, then the Titan auctions that start
 * next, and the viewer's own ones. Only those of `kinds`.
 */
export async function listAuctions(
	viewerId: Id | null,
	kinds: AuctionKinds = ALL_AUCTION_KINDS,
	now = new Date()
): Promise<AuctionList> {
	const runningNow = {
		...auctionKindFilter(kinds),
		endsAt: { $gt: now },
		startedAt: { $lte: now },
		status: "active" as const,
	};
	const since = new Date(now.getTime() - AUCTION_OWN_DAYS * DAY_MS);
	const [rows, upcoming, running, bids] = await Promise.all([
		MarketAuctionModel.find(runningNow)
			.sort({ endsAt: 1, _id: 1 })
			.limit(AUCTION_LIST_LIMIT)
			.lean<AuctionLean[]>(),
		// Only staff schedule a start, so these are few.
		MarketAuctionModel.find({
			...auctionKindFilter({ house: kinds.house, player: false }),
			startedAt: { $gt: now },
			status: "active",
		})
			.sort({ startedAt: 1, _id: 1 })
			.limit(AUCTION_UPCOMING_LIMIT)
			.lean<AuctionLean[]>(),
		MarketAuctionModel.countDocuments(runningNow),
		viewerId === null
			? (new Map() as OwnBids)
			: ownBids(viewerId, { at: { $gte: since } }),
	]);
	const own =
		viewerId === null ? [] : await ownAuctions(viewerId, bids, kinds, now);
	const unique = new Map(
		[...rows, ...upcoming, ...own].map((a) => [String(a._id), a])
	);
	return {
		auctions: await toViews([...unique.values()], viewerId, bids),
		now: now.toISOString(),
		running,
	};
}

const notFound = () =>
	new MarketError(404, "NOT_FOUND", "That auction does not exist.");

/** One auction as `viewerId` sees it, without its bids (the answer of a write). */
export async function auctionView(
	auction: AuctionLean,
	viewerId: Id | null
): Promise<Auction> {
	const bids: OwnBids =
		viewerId === null
			? new Map()
			: await ownBids(viewerId, { auctionId: auction._id });
	const [view] = await toViews([auction], viewerId, bids);
	if (!view) {
		throw notFound();
	}
	return view;
}

/** The page of one auction: its state, the newest bids and the usual price. */
export async function auctionDetail(
	auctionId: Id,
	viewerId: Id | null
): Promise<AuctionDetail> {
	const auction = await MarketAuctionModel.findById(
		toObjectId(auctionId)
	).lean<AuctionLean>();
	if (!auction) {
		throw notFound();
	}
	const [view, rows, summary] = await Promise.all([
		auctionView(auction, viewerId),
		MarketAuctionBidModel.find({ auctionId: auction._id })
			.sort({ seq: -1 })
			.limit(AUCTION_BIDS_LIMIT)
			.lean<BidLean[]>(),
		itemSummary(String(auction.itemId)),
	]);
	const viewer = viewerId === null ? null : String(viewerId);
	const bids: AuctionBid[] = rows.map((bid) => ({
		amount: bid.amount,
		at: bid.at.toISOString(),
		bidder: bid.bidder,
		extendedTo: bid.extendedTo?.toISOString() ?? null,
		id: String(bid._id),
		mine: String(bid.userId) === viewer,
	}));
	return {
		...view,
		bids,
		marketMedian: summary.median24h,
		now: new Date().toISOString(),
	};
}
