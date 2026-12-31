// Which auctions players see and bid on: the ones players put up (#535) and
// Titan's own (#244) have a flag each. An auction whose flag is off is not
// listed and answers like one that does not exist; it still ends on time
// (./auction-close.ts reads no flag).
//
// While `auctions` is off the two test accounts can still try it with each
// other (../core/test-accounts.ts). What they start is marked `test`: only the
// two of them ever see it, also after the flag goes on.
import { MarketAuctionModel } from "@hype/db";

import { isFlagEnabled } from "../core/flags";
import { isTestAccount, testersFor } from "../core/test-accounts";
import { type Id, MarketError, type ObjectId, toObjectId } from "./common";

export interface AuctionKinds {
	/** Titan's own, flag `houseAuctions`. */
	house: boolean;
	/** The ones players put up, flag `auctions`. */
	player: boolean;
	/** The two test accounts, when the viewer is one of them. */
	testers?: readonly string[];
}

export const ALL_AUCTION_KINDS: AuctionKinds = { house: true, player: true };

/** The kinds whose flag is on now, and the tests this viewer takes part in. */
export async function openAuctionKinds(
	viewerId: Id | null
): Promise<AuctionKinds> {
	const [house, player] = await Promise.all([
		isFlagEnabled("houseAuctions"),
		isFlagEnabled("auctions"),
	]);
	return { house, player, testers: testersFor(viewerId) };
}

interface KindFilter {
	_id?: { $in: ObjectId[] };
	createdById?: { $exists: boolean };
	sellerId?: { $in: ObjectId[] };
	test?: boolean | { $ne: boolean };
}

interface AuctionKindFilter extends KindFilter {
	$or?: KindFilter[];
}

/** The auctions everybody sees: never a test. */
function publishedFilter({ house, player }: AuctionKinds): KindFilter {
	if (house && player) {
		return { test: { $ne: true } };
	}
	if (house || player) {
		return { createdById: { $exists: house }, test: { $ne: true } };
	}
	return { _id: { $in: [] } };
}

/**
 * The part of a query that leaves only the auctions of `kinds`. It can hold an
 * `$or`: next to another one it goes in an `$and`.
 */
export function auctionKindFilter(kinds: AuctionKinds): AuctionKindFilter {
	const published = publishedFilter(kinds);
	const { testers = [] } = kinds;
	if (testers.length === 0) {
		return published;
	}
	return {
		$or: [
			published,
			{ sellerId: { $in: testers.map(toObjectId) }, test: true },
		],
	};
}

const notFound = () =>
	new MarketError(404, "NOT_FOUND", "That auction does not exist.");

/** Whether an auction this player starts now is a test; 404 when they may not. */
export async function startsTestAuction(userId: Id): Promise<boolean> {
	if (await isFlagEnabled("auctions")) {
		return false;
	}
	if (!isTestAccount(userId)) {
		throw notFound();
	}
	return true;
}

/** Throws a 404 for an auction this viewer may not see. */
export async function assertAuctionOpen(
	auctionId: Id,
	viewerId: Id | null
): Promise<void> {
	const kinds = await openAuctionKinds(viewerId);
	const open = await MarketAuctionModel.exists({
		$and: [{ _id: toObjectId(auctionId) }, auctionKindFilter(kinds)],
	});
	if (!open) {
		throw notFound();
	}
}
