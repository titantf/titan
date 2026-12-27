// Where the one copy of a Hunt Card is, and how it leaves its owner (#2027).
// Whatever holds it is closed first, the way its owner or a ban closes it: a
// held bid goes back to the bidder, a pending offer is cancelled. Only this
// one copy: the rest of the player's trading stays as it is.
import type { HuntCardPlace } from "@hype/contracts/hunt";
import {
	BankItemModel,
	InventoryItemModel,
	MarketAuctionModel,
	MarketListingModel,
	MysteryboxItemModel,
	MysteryboxModel,
	type mongoose,
	TradeItemModel,
	TradeOfferModel,
} from "@hype/db";

import {
	endCopy,
	moveFromMarket,
	releaseHeldItems,
	takeOutOfCollection,
} from "../inventory";
import { BOOK_REF } from "../inventory/item-gateway-book";
import { callOff } from "../market/auction-close";
import type { AuctionLean } from "../market/auction-views";
import { notify } from "../market/common";
import type { ListingLean } from "../market/listing-views";
import type { BoxLean } from "../market/mysterybox-list";
import { boxRef } from "../market/mysteryboxes";
import { type OfferLean, tradeRef } from "../market/trade-views";
import { HUNT_REF, type HuntCardDoc, type Id } from "./hunts";

type Session = mongoose.ClientSession;

export interface CardCopy {
	/** The inventory row, the listing or the held row. */
	id: Id;
	place: HuntCardPlace;
	/** The auction, bundle or book entry that holds it. */
	refId?: Id;
	steamId: string | null;
	userId: Id;
}

/** What can hold a copy outside the inventory; anything else is "elsewhere". */
const HELD_BY = new Map<string, HuntCardPlace>([
	["Auction", "auction"],
	[BOOK_REF, "collection"],
	["Mysterybox", "bundle"],
]);

type CardKey = Pick<HuntCardDoc, "itemId" | "serial">;

/** The rows of a batch by item and serial: only both together name a copy. */
const keyOf = (itemId: Id, serial: number | null | undefined): string =>
	`${itemId}:${serial}`;

interface Copies {
	itemId: { $in: Id[] };
	serial: { $in: number[] };
}
type Found = Map<string, CardCopy>;

async function inInventories(where: Copies, session?: Session): Promise<Found> {
	const rows = await InventoryItemModel.find(
		where,
		{ itemId: 1, serial: 1, steamId: 1, userId: 1, wrap: 1 },
		{ session }
	).lean<
		{
			_id: Id;
			itemId: Id;
			serial: number;
			steamId?: string;
			userId: Id;
			wrap?: unknown;
		}[]
	>();
	return new Map(
		rows.map((row) => [
			keyOf(row.itemId, row.serial),
			{
				id: row._id,
				place: row.wrap ? "wrapped" : "inventory",
				steamId: row.steamId ?? null,
				userId: row.userId,
			},
		])
	);
}

async function inListings(where: Copies, session?: Session): Promise<Found> {
	const rows = await MarketListingModel.find(
		{
			itemId: where.itemId,
			"snapshot.serial": where.serial,
			status: "active",
		},
		{ itemId: 1, sellerId: 1, sellerSteamId: 1, "snapshot.serial": 1 },
		{ session }
	).lean<
		{
			_id: Id;
			itemId: Id;
			sellerId: Id;
			sellerSteamId?: string;
			snapshot?: { serial?: number };
		}[]
	>();
	return new Map(
		rows.map((row) => [
			keyOf(row.itemId, row.snapshot?.serial),
			{
				id: row._id,
				place: "listing",
				steamId: row.sellerSteamId ?? null,
				userId: row.sellerId,
			},
		])
	);
}

async function heldElsewhere(where: Copies, session?: Session): Promise<Found> {
	const rows = await BankItemModel.find(
		{ deleted: false, ...where },
		{ itemId: 1, lockRef: 1, serial: 1, steamId: 1, userId: 1 },
		{ session }
	).lean<
		{
			_id: Id;
			itemId: Id;
			lockRef?: { refId?: Id; refType?: string } | null;
			serial: number;
			steamId?: string;
			userId: Id;
		}[]
	>();
	return new Map(
		rows.map((row) => [
			keyOf(row.itemId, row.serial),
			{
				id: row._id,
				place: HELD_BY.get(row.lockRef?.refType ?? "") ?? "elsewhere",
				refId: row.lockRef?.refId,
				steamId: row.steamId ?? null,
				userId: row.userId,
			},
		])
	);
}

/**
 * The copies of these cards and their owners, in the order of `cards`. Null
 * for one in none of the places a copy can be: not found by anybody yet, used
 * up, or moving at this very moment. Each place is only asked for the cards
 * that were not in the one before.
 */
export async function findCopies(
	cards: readonly CardKey[],
	session?: Session
): Promise<(CardCopy | null)[]> {
	const found: Found = new Map();
	for (const read of [inInventories, inListings, heldElsewhere]) {
		const missing = cards.flatMap(({ itemId, serial }) =>
			typeof serial === "number" && !found.has(keyOf(itemId, serial))
				? [{ itemId, serial }]
				: []
		);
		if (missing.length === 0) {
			break;
		}
		const where = {
			itemId: { $in: missing.map((card) => card.itemId) },
			serial: { $in: missing.map((card) => card.serial) },
		};
		// One after another: the next place is only asked for what this one did not have.
		for (const [key, copy] of await read(where, session)) {
			if (!found.has(key)) {
				found.set(key, copy);
			}
		}
	}
	return cards.map(({ itemId, serial }) =>
		typeof serial === "number"
			? (found.get(keyOf(itemId, serial)) ?? null)
			: null
	);
}

/** The copy of one card, as `findCopies`. */
export async function findCopy(
	card: CardKey,
	session?: Session
): Promise<CardCopy | null> {
	const [copy = null] = await findCopies([card], session);
	return copy;
}

/** Cancel the pending trade offers with this copy in them; tell the other side. */
async function cancelOffers(
	inventoryItemId: Id,
	ownerId: Id,
	now: Date,
	session: Session
): Promise<void> {
	const rows = await TradeItemModel.find(
		{ inventoryItemId },
		{ tradeId: 1 },
		{ session }
	).lean<{ tradeId: Id }[]>();
	if (rows.length === 0) {
		return;
	}
	const open = {
		_id: { $in: rows.map((row) => row.tradeId) },
		status: "pending" as const,
	};
	const offers = await TradeOfferModel.find(
		open,
		{ legacyId: 1, partnerId: 1, senderId: 1 },
		{ session }
	).lean<Pick<OfferLean, "_id" | "legacyId" | "partnerId" | "senderId">[]>();
	if (offers.length === 0) {
		return;
	}
	await TradeOfferModel.updateMany(
		open,
		{ $set: { endedAt: now, status: "cancelled" } },
		{ session }
	);
	await notify(
		offers.map((offer) => ({
			category: "trading" as const,
			message: "This trade offer was cancelled.",
			payload: { tradeId: String(offer._id) },
			recipientId: offer.senderId.equals(ownerId)
				? offer.partnerId
				: offer.senderId,
			title: `Trade Offer #${tradeRef(offer)}`,
			type: "trade.cancelled",
		})),
		session
	);
}

/** Take the listing down. */
async function closeListing(
	copy: CardCopy,
	now: Date,
	session: Session
): Promise<boolean> {
	const listing = await MarketListingModel.findOneAndUpdate(
		{ _id: copy.id, status: "active" },
		{ $set: { closedAt: now, status: "removed" } },
		{ returnDocument: "before", session }
	).lean<ListingLean>();
	if (!listing) {
		return false;
	}
	await moveFromMarket(listing, copy, "unlisted", session);
	return true;
}

/** Call the auction off; the player who leads gets the bid back. */
async function closeAuction(
	copy: CardCopy,
	now: Date,
	session: Session
): Promise<boolean> {
	const auction = await MarketAuctionModel.findOne(
		{ _id: copy.refId, status: "active" },
		null,
		{ session }
	).lean<AuctionLean>();
	return (
		auction !== null &&
		(await callOff(auction, "leader", now, session)) !== null
	);
}

/** Cancel the unsold bundle; all that is in it goes back to its seller. */
async function closeBundle(
	copy: CardCopy,
	now: Date,
	session: Session
): Promise<boolean> {
	const box = await MysteryboxModel.findOneAndUpdate(
		{ _id: copy.refId, status: "active" },
		{ $set: { closedAt: now, status: "cancelled" } },
		{ returnDocument: "before", session }
	).lean<BoxLean>();
	if (!box) {
		return false;
	}
	const rows = await MysteryboxItemModel.find(
		{ boxId: box._id },
		{ bankItemId: 1 },
		{ session }
	).lean();
	await releaseHeldItems(boxRef(box._id), session, {
		ids: rows.map((row) => row.bankItemId),
		userId: box.sellerId,
	});
	return true;
}

/** Bring the copy back to its owner's inventory. False: it has to wait. */
async function closePlace(
	copy: CardCopy,
	now: Date,
	session: Session
): Promise<boolean> {
	switch (copy.place) {
		case "inventory":
		case "wrapped":
			await cancelOffers(copy.id, copy.userId, now, session);
			return true;
		case "listing":
			return await closeListing(copy, now, session);
		case "auction":
			return await closeAuction(copy, now, session);
		case "bundle":
			return await closeBundle(copy, now, session);
		case "collection":
			if (!(copy.refId && copy.steamId)) {
				return false;
			}
			await takeOutOfCollection(
				{ steamId: copy.steamId, userId: copy.userId },
				copy.refId,
				{ session }
			);
			return true;
		default:
			// A game or a parcel has it: other players have a stake in that.
			return false;
	}
}

/**
 * Take the copy of a card from its owner for good, in the caller's
 * transaction. False when something holds it that can't be closed now;
 * nothing was written then.
 */
export async function endCardCopy(
	card: CardKey & Pick<HuntCardDoc, "huntId">,
	copy: CardCopy,
	now: Date,
	session: Session
): Promise<boolean> {
	if (!(await closePlace(copy, now, session))) {
		return false;
	}
	const gone = await endCopy(
		{ itemId: card.itemId, serial: card.serial, userId: copy.userId },
		{
			event: "revoked",
			ref: { id: card.huntId, type: HUNT_REF },
			via: "hunt-return",
		},
		session
	);
	if (!gone) {
		// Rolls back what was closed above; the next run looks again.
		throw new Error(`hunt card with serial ${card.serial} moved away`);
	}
	return true;
}
