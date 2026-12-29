// The auction house (#535): start an auction, bid, cancel. The end is in
// ./auction-close.ts, the reads in ./auction-views.ts, the rules and numbers
// in @hype/contracts/auction-rules. Titan's own auctions (#244) are put up in
// ./house-auctions.ts and take their bids here.
//
// Escrow: a bid takes its whole amount out of the bidder's credits at once.
// A higher bid gives it back in the same transaction, so a running auction
// holds exactly its leading bid and nothing else. Credits of all players + the
// leading bids of all running auctions never change (auctions.test.ts).
import {
	AUCTION_RULES,
	chargedBid,
	endAfterBid,
	minIncrement,
	nextMinBid,
	winningBid,
} from "@hype/contracts/auction-rules";
import { LISTING_PRICE_MULTIPLIER } from "@hype/contracts/market-limits";
import {
	InventoryItemModel,
	MarketAuctionBidModel,
	MarketAuctionModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit, debit } from "@hype/db/lib/wallet";

import { isBeingErased } from "../core/account-data/erasing";
import { sharesAddress } from "../core/shared-address";
import { holdItems } from "../inventory";
import {
	AUCTION_REF,
	auctionHold,
	auctionLabel,
	auctionPayload,
	callOff,
	sellToLeader,
} from "./auction-close";
import { type AuctionLean, isPlayerAuction, startedBy } from "./auction-views";
import {
	type Actor,
	dollars,
	type Id,
	MarketError,
	notify,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import { listRefusal } from "./listings";
import { referencePrice, validateListingPrice } from "./price-cap";
import { heldWear } from "./sale-wear";
import { afterItemWrite } from "./settlement";
import { assertShelfFree } from "./shelves";
import { assertItemMarketable, assertMarketable } from "./tradable";
import { assertTransferAllowed } from "./transfer-guard";

/** Two bids at once conflict; the later one retries on the new state. */
const TX = { maxRetries: 30 } as const;

const notFound = () =>
	new MarketError(404, "NOT_FOUND", "That auction does not exist.");

const changed = () =>
	new MarketError(
		409,
		"CONFLICT",
		"This auction just changed. Reload and try again."
	);

/** An account that is being erased takes on nothing new. */
async function assertKept(actor: Actor, session: Session): Promise<void> {
	if (await isBeingErased(actor.userId, session)) {
		throw new MarketError(
			409,
			"DELETION_STARTED",
			"Your account is being deleted."
		);
	}
}

export interface StartAuctionInput {
	/** "Buy now" price in cents, or null for none. */
	buyout: number | null;
	durationMs: number;
	inventoryItemId: Id;
	/** Lowest first bid in cents. */
	startPrice: number;
}

/** The prices of a new auction against its rules and the item's price cap. */
function assertPrices(input: StartAuctionInput, shopPrice: number): void {
	if (!AUCTION_RULES.durations.some((d) => d.ms === input.durationMs)) {
		throw new MarketError(
			400,
			"INVALID_DURATION",
			"Pick one of the durations for the auction."
		);
	}
	validateListingPrice(input.startPrice, shopPrice);
	if (input.startPrice < AUCTION_RULES.minStartCents) {
		throw new MarketError(
			400,
			"PRICE_TOO_LOW",
			`The start price is at least ${dollars(AUCTION_RULES.minStartCents)}.`
		);
	}
	if (input.buyout === null) {
		return;
	}
	validateListingPrice(input.buyout, shopPrice);
	const lowest = input.startPrice + minIncrement(input.startPrice);
	if (input.buyout < lowest) {
		throw new MarketError(
			400,
			"BUYOUT_TOO_LOW",
			`The "buy now" price is at least ${dollars(lowest)}.`
		);
	}
}

async function startInTransaction(
	actor: Actor,
	input: StartAuctionInput,
	session: Session
): Promise<AuctionLean> {
	const sellerId = toObjectId(actor.userId);
	const row = await InventoryItemModel.findOne(
		{ _id: toObjectId(input.inventoryItemId), userId: sellerId },
		null,
		{ session }
	).lean();
	if (!row) {
		throw new MarketError(
			404,
			"NOT_FOUND",
			"That item is not in your inventory."
		);
	}
	await assertTransferAllowed({ actor, kind: "market", session });
	const refusal = listRefusal(row);
	if (refusal) {
		throw new MarketError(409, refusal.code, refusal.message);
	}
	const def = await StoreItemModel.findById(row.itemId, null, {
		session,
	}).lean();
	if (!def) {
		throw new MarketError(404, "NOT_FOUND", "Unknown item.");
	}
	assertMarketable(def);
	const shopPrice = await referencePrice(def, session);
	assertPrices(input, shopPrice);
	await assertKept(actor, session);
	await assertShelfFree(actor, session);
	const _id = new mongoose.Types.ObjectId();
	const [held] = await holdItems(
		sellerId,
		[row._id],
		auctionHold(_id),
		session
	);
	const now = new Date();
	const [auction] = await MarketAuctionModel.create(
		[
			{
				_id,
				...(input.buyout === null ? {} : { buyout: input.buyout }),
				...(shopPrice > 0 ? { cap: shopPrice * LISTING_PRICE_MULTIPLIER } : {}),
				durationMs: input.durationMs,
				endsAt: new Date(now.getTime() + input.durationMs),
				heldItemId: held?.id,
				itemId: row.itemId,
				sellerId,
				sellerSteamId: actor.steamId ?? undefined,
				startedAt: now,
				startPrice: input.startPrice,
			},
		],
		{ session }
	);
	if (!auction) {
		throw new Error("Auction insert failed");
	}
	return auction.toObject() as unknown as AuctionLean;
}

/** Put one of the caller's own items up for auction: it is held until the end. */
export function startAuction(
	actor: Actor,
	input: StartAuctionInput
): Promise<AuctionLean> {
	return afterItemWrite(
		withTransaction((session) => startInTransaction(actor, input, session), TX),
		(auction) => auction?.itemId
	);
}

/** The number other players see for this bidder: their first bid counts. */
async function bidderNumber(
	auction: AuctionLean,
	userId: ObjectId,
	session: Session
): Promise<number> {
	const earlier = await MarketAuctionBidModel.findOne(
		{ auctionId: auction._id, userId },
		{ bidder: 1 },
		{ session }
	).lean<{ bidder: number }>();
	return earlier?.bidder ?? auction.bidderCount + 1;
}

function assertBidAmount(amount: number, auction: AuctionLean): void {
	const lowest = nextMinBid(auctionLadder(auction));
	if (!Number.isSafeInteger(amount) || amount < lowest) {
		throw new MarketError(
			409,
			"BID_TOO_LOW",
			`The next bid is at least ${dollars(lowest)}.`,
			{ minimum: lowest }
		);
	}
}

const auctionLadder = (auction: AuctionLean) => ({
	buyout: auction.buyout ?? null,
	cap: auction.cap ?? null,
	currentBid: auction.currentBid ?? null,
	startPrice: auction.startPrice,
});

/** Take the credits of a bid; the outbid leader gets theirs back and is told. */
async function moveEscrow(
	auction: AuctionLean,
	bid: { amount: number; userId: ObjectId; wins: boolean },
	session: Session
): Promise<void> {
	const ref = { id: auction._id, type: AUCTION_REF };
	const held = auction.leaderId ? (auction.currentBid ?? 0) : 0;
	const raises = auction.leaderId?.equals(bid.userId) ?? false;
	const player = isPlayerAuction(auction);
	// $gte guard in the wallet: a bid never takes more than the bidder has.
	await debit(bid.userId, "credits", bid.amount - (raises ? held : 0), {
		meta: { bid: bid.amount, itemId: String(auction.itemId) },
		reason: player ? "market.auction.bid" : "market.house-auction.bid",
		ref,
		session,
	});
	if (raises || !auction.leaderId || held === 0) {
		return;
	}
	await credit(auction.leaderId, "credits", held, {
		meta: { bid: held, itemId: String(auction.itemId) },
		reason: player ? "market.auction.outbid" : "market.house-auction.outbid",
		ref,
		session,
	});
	const label = await auctionLabel(auction, session);
	const back = `Your ${dollars(held)} is back in your balance.`;
	const payload = auctionPayload(auction._id);
	await notify(
		[
			{
				category: "market",
				message: bid.wins
					? `Somebody bought ${label} for ${dollars(bid.amount)}. ${back}`
					: `Somebody bid ${dollars(bid.amount)} on ${label}. ${back}`,
				// `#bid` opens the bid window of the page, to bid again at once.
				payload: bid.wins
					? payload
					: { ...payload, href: `${payload.href}#bid` },
				recipientId: auction.leaderId,
				title: "You Were Outbid",
				type: "market.auction.outbid",
			},
		],
		session
	);
}

function assertTakesBids(auction: AuctionLean, now: Date): void {
	if (auction.status !== "active" || auction.endsAt <= now) {
		throw new MarketError(409, "AUCTION_ENDED", "This auction is over.");
	}
	if (auction.startedAt > now) {
		throw new MarketError(
			409,
			"NOT_STARTED",
			"This auction has not started yet."
		);
	}
}

/** Bans, limits and the item: may this player bid on this auction? */
async function assertMayTrade(
	actor: Actor,
	auction: AuctionLean,
	now: Date,
	session: Session
): Promise<void> {
	await assertKept(actor, session);
	const player = isPlayerAuction(auction);
	await assertTransferAllowed({
		actor,
		creditsFrom: [actor],
		givers: player
			? [{ steamId: auction.sellerSteamId ?? null, userId: auction.sellerId }]
			: [],
		kind: "market",
		now,
		session,
	});
	if (player) {
		// Staff may have taken the item off the Marketplace since the start.
		// Titan's own auctions may offer items players cannot sell.
		await assertItemMarketable(auction.itemId, session);
	}
}

/** The seller does not bid through a second account. It never says why. */
async function assertNotSeller(
	auction: AuctionLean,
	userId: ObjectId,
	now: Date,
	session: Session
): Promise<void> {
	if (
		isPlayerAuction(auction) &&
		(await sharesAddress(userId, [auction.sellerId], now, session))
	) {
		throw new MarketError(
			403,
			"BID_REFUSED",
			"You cannot bid on this auction."
		);
	}
}

async function bidInTransaction(
	actor: Actor,
	auctionId: Id,
	amount: number,
	now: Date,
	session: Session
): Promise<AuctionLean> {
	const userId = toObjectId(actor.userId);
	const auction = await MarketAuctionModel.findById(
		toObjectId(auctionId),
		null,
		{ session }
	).lean<AuctionLean>();
	if (!auction) {
		throw notFound();
	}
	if (startedBy(auction, userId)) {
		throw new MarketError(
			403,
			"OWN_AUCTION",
			"You cannot bid on your own auction."
		);
	}
	const charged = chargedBid(amount, auctionLadder(auction));
	const mine = auction.leaderId?.equals(userId) ?? false;
	if (
		mine &&
		auction.currentBid === charged &&
		(auction.status === "active" || auction.status === "sold")
	) {
		// The same bid sent again: it is placed already, nothing moves again.
		return auction;
	}
	assertTakesBids(auction, now);
	await assertMayTrade(actor, auction, now, session);
	assertBidAmount(charged, auction);
	await assertNotSeller(auction, userId, now, session);
	const bidder = await bidderNumber(auction, userId, session);
	const wins = charged === winningBid(auctionLadder(auction));
	const endsAt = new Date(endAfterBid(auction.endsAt.getTime(), now.getTime()));
	const leaderWear = await heldWear(auction.heldItemId, session);
	const extended = !wins && endsAt.getTime() !== auction.endsAt.getTime();
	// Conditional on what was read: of two bids at once only one is this step.
	const next = await MarketAuctionModel.findOneAndUpdate(
		{
			_id: auction._id,
			bidCount: auction.bidCount,
			endsAt: auction.endsAt,
			status: "active",
		},
		{
			$inc: {
				bidCount: 1,
				...(bidder > auction.bidderCount ? { bidderCount: 1 } : {}),
				...(extended ? { extensions: 1 } : {}),
			},
			$set: {
				currentBid: charged,
				leader: bidder,
				leaderId: userId,
				leaderWear,
				...(extended ? { endsAt } : {}),
				...(actor.steamId ? { leaderSteamId: actor.steamId } : {}),
			},
			...(actor.steamId ? {} : { $unset: { leaderSteamId: 1 } }),
		},
		{ returnDocument: "after", session }
	).lean<AuctionLean>();
	if (!next) {
		throw changed();
	}
	await moveEscrow(auction, { amount: charged, userId, wins }, session);
	await MarketAuctionBidModel.create(
		[
			{
				amount: charged,
				at: now,
				auctionId: auction._id,
				bidder,
				...(extended ? { extendedTo: endsAt } : {}),
				seq: next.bidCount,
				userId,
			},
		],
		{ session }
	);
	if (!wins) {
		return next;
	}
	const sold = await sellToLeader(next, now, session, true);
	if (!sold) {
		throw changed();
	}
	return sold;
}

/**
 * Bid `amount` cents. A bid at "buy now" (or at the price cap) wins at once.
 * `clock` is read again for every attempt: a bid that waited behind another
 * one is judged by the time it goes through.
 */
export function placeBid(
	actor: Actor,
	auctionId: Id,
	amount: number,
	clock: () => Date = () => new Date()
): Promise<AuctionLean> {
	return afterItemWrite(
		withTransaction(
			(session) => bidInTransaction(actor, auctionId, amount, clock(), session),
			TX
		),
		(auction) => auction?.itemId
	);
}

/** Cancel the caller's own auction while nobody has bid: the item returns. */
export function cancelAuction(
	actor: Actor,
	auctionId: Id
): Promise<AuctionLean> {
	return afterItemWrite(
		withTransaction(async (session) => {
			// Ownership is part of the filter: nobody cancels another's auction.
			const auction = await MarketAuctionModel.findOne(
				{ _id: toObjectId(auctionId), sellerId: toObjectId(actor.userId) },
				null,
				{ session }
			).lean<AuctionLean>();
			if (!auction) {
				throw notFound();
			}
			if (auction.status === "cancelled") {
				// A repeated cancel: the auction as it is, nothing moves again.
				return auction;
			}
			const now = new Date();
			if (auction.status !== "active" || auction.endsAt <= now) {
				throw new MarketError(409, "AUCTION_ENDED", "This auction is over.");
			}
			if (auction.bidCount > 0) {
				throw new MarketError(
					409,
					"HAS_BIDS",
					"Somebody has bid, so this auction can no longer be cancelled."
				);
			}
			const closed = await callOff(auction, "nobody", now, session);
			if (!closed) {
				throw changed();
			}
			return closed;
		}, TX),
		(auction) => auction?.itemId
	);
}
