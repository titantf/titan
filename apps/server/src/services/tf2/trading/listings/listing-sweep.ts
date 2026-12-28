// Closes Outpost listings whose every item left the trader's backpack
// (#1373). Steam is read through the one Steam module, once per trader for
// all of their live listings.
//
// Closing someone's listing by mistake is worse than closing it late, so a
// listing closes only when two reads, GONE_CONFIRM_MS or more apart, both
// show none of its items. A read that failed, is stale or private, or in
// which some item could not be read proves nothing and changes nothing.

import { type Tf2ListingDoc, Tf2ListingModel } from "@hype/db";
import type { UpdateQuery } from "mongoose";

import { defaultSteamReader } from "../../steam/default-reader";
import { isTf2SteamError, type Tf2SteamFailure } from "../../steam/errors";
import type { PlayerItemsRead } from "../../steam/reader";
import { asFilter, LIVE_FILTER } from "../posts/post-store";

const MINUTE_MS = 60_000;
/** Traders read per run. */
export const SWEEP_OWNERS = 20;
/** A listing looked at more recently than this waits. */
export const RECHECK_MS = 30 * MINUTE_MS;
/** Least time between the two reads that close a listing. */
export const GONE_CONFIRM_MS = 10 * MINUTE_MS;
/** Steam not answering this many traders in a run ends the run. */
const MAX_UNAVAILABLE = 3;
/** Listings looked through for SWEEP_OWNERS traders (up to 60 live ones each). */
const QUEUE_LIMIT = 1200;

type SweptListing = Pick<
	Tf2ListingDoc,
	"_id" | "itemsGoneAt" | "itemsMissingAt" | "ownerSteamId" | "updatedAt"
> & { haves: { assetId: string }[] };

const FIELDS = {
	"haves.assetId": 1,
	itemsGoneAt: 1,
	itemsMissingAt: 1,
	ownerSteamId: 1,
	updatedAt: 1,
};

export interface ListingSweepOptions {
	now?: Date;
	/** Traders to read; SWEEP_OWNERS by default. */
	owners?: number;
	/** The whole backpack of a trader; the server's Steam reader by default. */
	read?: (steamId: string) => Promise<PlayerItemsRead>;
	signal?: AbortSignal;
}

export interface ListingSweepResult {
	/** Traders whose backpack was read. */
	checked: number;
	closed: number;
	/** Why the run ended early, if it did. */
	stopped: Tf2SteamFailure | null;
	/** Traders whose read proved nothing (private, failed, incomplete). */
	unread: number;
}

const readWhole = (steamId: string) =>
	defaultSteamReader().playerItems(steamId, { scope: "all" });

/** The traders whose live listings waited longest, longest first. */
async function dueOwners(now: Date, limit: number): Promise<string[]> {
	const due = new Date(now.getTime() - RECHECK_MS);
	const queue = await Tf2ListingModel.find(
		asFilter<Tf2ListingDoc>({ kind: "listing", status: LIVE_FILTER }),
		{ itemsCheckedAt: 1, ownerSteamId: 1 }
	)
		.sort("itemsCheckedAt")
		.limit(QUEUE_LIMIT)
		.lean<Pick<Tf2ListingDoc, "itemsCheckedAt" | "ownerSteamId">[]>();
	const waiting = queue.filter(
		(listing) => !listing.itemsCheckedAt || listing.itemsCheckedAt <= due
	);
	return [...new Set(waiting.map((listing) => listing.ownerSteamId))].slice(
		0,
		limit
	);
}

const liveListingsOf = (ownerSteamId: string): Promise<SweptListing[]> =>
	Tf2ListingModel.find(
		asFilter<Tf2ListingDoc>({
			kind: "listing",
			ownerSteamId,
			status: LIVE_FILTER,
		}),
		FIELDS
	)
		.lean<SweptListing[]>()
		.exec();

/**
 * The asset ids in a backpack, or null when the read cannot prove that an
 * item is missing: private, stale, or with items that did not parse.
 */
export function provenAssets(read: PlayerItemsRead): Set<string> | null {
	if (read.private || read.stale || read.items.length < read.totalItems) {
		return null;
	}
	return new Set(read.items.map((item) => String(item.id)));
}

/**
 * Marks a trader's listings as looked at, which puts them at the back of the
 * queue. updatedAt stays: it says when the listing itself last changed.
 */
async function markChecked(ownerSteamId: string, now: Date): Promise<void> {
	await Tf2ListingModel.updateMany(
		asFilter<Tf2ListingDoc>({
			kind: "listing",
			ownerSteamId,
			status: LIVE_FILTER,
		}),
		{ $set: { itemsCheckedAt: now } },
		{ timestamps: false }
	);
}

/**
 * What a read that shows some or all items of a listing changes: it is not
 * gone, and auto-bump leaves it alone while one item is missing (#3965).
 */
function leftUpdate(
	listing: SweptListing,
	left: number,
	readAt: Date
): UpdateQuery<Tf2ListingDoc> | null {
	// A read from before the last edit says nothing about a missing item.
	const missing = left < listing.haves.length && readAt > listing.updatedAt;
	if (!listing.itemsGoneAt && missing === Boolean(listing.itemsMissingAt)) {
		return null;
	}
	return missing
		? { $set: { itemsMissingAt: readAt }, $unset: { itemsGoneAt: 1 } }
		: { $unset: { itemsGoneAt: 1, itemsMissingAt: 1 } };
}

/** Applies one good read to one listing; true when it closed it. */
async function applyRead(
	listing: SweptListing,
	assets: ReadonlySet<string>,
	readAt: Date,
	now: Date
): Promise<boolean> {
	// Unchanged since it was loaded: not closed, edited or bumped meanwhile.
	const same = asFilter<Tf2ListingDoc>({
		_id: listing._id,
		status: LIVE_FILTER,
		updatedAt: listing.updatedAt,
	});
	const left = listing.haves.filter((have) => assets.has(have.assetId)).length;
	if (left > 0) {
		const update = leftUpdate(listing, left, readAt);
		if (update) {
			await Tf2ListingModel.updateOne(same, update, { timestamps: false });
		}
		return false;
	}
	// A read from before the listing or its last edit says nothing about it.
	if (readAt <= listing.updatedAt) {
		return false;
	}
	// A first look from before the last edit was about other items.
	const goneAt = listing.itemsGoneAt ?? null;
	if (!goneAt || goneAt <= listing.updatedAt) {
		await Tf2ListingModel.updateOne(
			same,
			{ $set: { itemsGoneAt: readAt } },
			{ timestamps: false }
		);
		return false;
	}
	if (readAt.getTime() - goneAt.getTime() < GONE_CONFIRM_MS) {
		return false;
	}
	const result = await Tf2ListingModel.updateOne(same, {
		$set: { closedAt: now, closedReason: "items_gone", status: "closed" },
	});
	return result.modifiedCount > 0;
}

/** Reads one trader's backpack and closes the listings it proves empty. */
async function sweepOwner(
	steamId: string,
	read: (steamId: string) => Promise<PlayerItemsRead>,
	now: Date
): Promise<number | null> {
	const [listings, backpack] = await Promise.all([
		liveListingsOf(steamId),
		read(steamId),
	]);
	const assets = provenAssets(backpack);
	if (!assets) {
		return null;
	}
	const closed = await Promise.all(
		listings.map((listing) =>
			applyRead(listing, assets, backpack.fetchedAt, now)
		)
	);
	return closed.filter(Boolean).length;
}

/** The failure of a Steam read; any other error is a fault and is thrown. */
function steamFailure(error: unknown): Tf2SteamFailure {
	if (isTf2SteamError(error)) {
		return error.failure;
	}
	throw error;
}

/** One run over the traders whose listings waited longest. */
export async function sweepGoneListings({
	now = new Date(),
	owners = SWEEP_OWNERS,
	read = readWhole,
	signal,
}: ListingSweepOptions = {}): Promise<ListingSweepResult> {
	const result: ListingSweepResult = {
		checked: 0,
		closed: 0,
		stopped: null,
		unread: 0,
	};
	let unavailable = 0;
	for (const steamId of await dueOwners(now, owners)) {
		if (signal?.aborted) {
			break;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one Steam read at a time spares the call budget
			const closed = await sweepOwner(steamId, read, now);
			result.checked += 1;
			result.closed += closed ?? 0;
			result.unread += closed === null ? 1 : 0;
		} catch (error) {
			const failure = steamFailure(error);
			if (failure === "rate_limited" || failure === "not_configured") {
				// Nothing was learned: these traders keep their place in the queue.
				result.stopped = failure;
				break;
			}
			result.unread += 1;
			unavailable += failure === "unavailable" ? 1 : 0;
		}
		await markChecked(steamId, now);
		if (unavailable >= MAX_UNAVAILABLE) {
			result.stopped = "unavailable";
			break;
		}
	}
	return result;
}
