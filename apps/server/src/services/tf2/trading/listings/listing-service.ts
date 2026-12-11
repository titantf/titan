// Outpost-style trade listings: haves verified against the owner's Steam
// backpack by asset id, wants checked against the item catalog. Keys and
// metal only: a want is an item, a price in keys and metal, or a short text
// held to the offer rule.

import type { OwnedItem } from "@hype/contracts/tf2-trading/items";
import type {
	ListingBrowse,
	ListingInput,
	ListingUpdate,
	Want,
	WantInput,
} from "@hype/contracts/tf2-trading/listing";
import {
	MAX_LISTING_HAVES,
	MAX_LISTING_WANTS,
	MAX_LIVE_LISTINGS,
	MAX_OFFERS_TEXT,
} from "@hype/contracts/tf2-trading/listing";
import { MAX_NOTE_LENGTH } from "@hype/contracts/tf2-trading/posts";
import type { Tf2ListingDoc } from "@hype/db";
import { Tf2ListingModel } from "@hype/db";

import type { SteamActor } from "../access";
import type { Catalog } from "../catalog/catalog";
import type { TradingDeps } from "../deps";
import { assertAllowedText, closedError, Tf2TradingError } from "../errors";
import { describeSpec } from "../items/describe";
import { ownedItems } from "../items/owned";
import type { FieldFilter, ItemSearch } from "../items/spec-query";
import {
	acceptsFilter,
	isOpenSearch,
	satisfiesFilter,
} from "../items/spec-query";
import { assertMaxItems, assertMaxLength } from "../limits";
import { assertOwnOfferLink } from "../posts/offer-link";
import {
	asFilter,
	assertLive,
	assertUnderLiveCap,
	enforceLiveCap,
	LIVE_FILTER,
	publicFilter,
} from "../posts/post-store";

/** The free text of a listing, held to the offer rule and the length caps. */
function assertListingText(input: ListingUpdate): void {
	if (input.note !== undefined) {
		assertMaxLength(input.note, MAX_NOTE_LENGTH, "note");
		assertAllowedText(input.note, "note"); // SECURITY PASS: keys and metal only
	}
	for (const [index, want] of (input.wants ?? []).entries()) {
		if (want.kind === "offers") {
			assertMaxLength(want.text, MAX_OFFERS_TEXT, `wants.${index}.text`);
			assertAllowedText(want.text, `wants.${index}.text`); // SECURITY PASS: keys and metal only
		}
	}
}

function resolveWants(catalog: Catalog, wants: readonly WantInput[]): Want[] {
	assertMaxItems(wants, MAX_LISTING_WANTS, "wants");
	return wants.map((want, index) =>
		want.kind === "item"
			? {
					item: describeSpec(catalog, want.spec, `wants.${index}.spec`),
					kind: "item",
				}
			: want
	);
}

function alreadyListed(
	clash: Tf2ListingDoc,
	assetIds: readonly string[]
): Tf2TradingError {
	const listed = clash.haves.find((have) => assetIds.includes(have.assetId));
	return new Tf2TradingError(
		409,
		"ASSET_ALREADY_LISTED",
		`${listed?.name ?? "An item"} is already in your listing ${clash._id.toString()}`
	);
}

/** Another live listing of the owner that already offers one of these assets. */
function findClash(
	ownerId: string,
	assetIds: readonly string[],
	exceptListingId?: string
): Promise<Tf2ListingDoc | null> {
	return Tf2ListingModel.findOne(
		asFilter<Tf2ListingDoc>({
			"haves.assetId": { $in: assetIds },
			ownerId,
			status: LIVE_FILTER,
			...(exceptListingId ? { _id: { $ne: exceptListingId } } : {}),
		})
	).lean<Tf2ListingDoc>();
}

/**
 * The owner's items for these asset ids, each tradable and in no other live
 * listing of theirs.
 */
async function resolveHaves(
	deps: TradingDeps,
	owner: SteamActor,
	assetIds: readonly string[],
	exceptListingId?: string
): Promise<OwnedItem[]> {
	assertMaxItems(assetIds, MAX_LISTING_HAVES, "haves");
	// SECURITY PASS: the backpack read is the session user's own, never a client's Steam id
	const items = await ownedItems(deps, owner.steamId, assetIds);
	const clash = await findClash(owner.userId, assetIds, exceptListingId);
	if (clash) {
		throw alreadyListed(clash, assetIds);
	}
	return items;
}

export async function createListing(
	deps: TradingDeps,
	owner: SteamActor,
	input: ListingInput
): Promise<Tf2ListingDoc> {
	assertListingText(input);
	assertOwnOfferLink(input.tradeOfferUrl, owner.steamId);
	const wants = resolveWants(await deps.catalog(), input.wants);
	await assertUnderLiveCap("listing", owner.userId, MAX_LIVE_LISTINGS);
	const haves = await resolveHaves(deps, owner, input.haves);
	const now = deps.now();
	const created = (
		await Tf2ListingModel.create({
			bumpedAt: now,
			createdAt: now,
			haves,
			note: input.note ?? "",
			ownerId: owner.userId,
			ownerSteamId: owner.steamId,
			tradeOfferUrl: input.tradeOfferUrl,
			wants,
		})
	).toObject<Tf2ListingDoc>();
	await enforceLiveCap(created, MAX_LIVE_LISTINGS);
	// Two listings sent at once both pass the clash check; the later one goes.
	const clash = await findClash(
		owner.userId,
		input.haves,
		created._id.toString()
	);
	if (clash && clash._id.toString() < created._id.toString()) {
		await Tf2ListingModel.deleteOne(
			asFilter<Tf2ListingDoc>({ _id: created._id })
		);
		throw alreadyListed(clash, input.haves);
	}
	return created;
}

/** Applies an owner's edit to a live listing they own (loaded by the caller). */
export async function updateListing(
	deps: TradingDeps,
	owner: SteamActor,
	listing: Tf2ListingDoc,
	update: ListingUpdate
): Promise<Tf2ListingDoc> {
	assertLive(listing);
	assertListingText(update);
	const changes: Partial<
		Pick<Tf2ListingDoc, "haves" | "note" | "tradeOfferUrl" | "wants">
	> = {};
	if (update.tradeOfferUrl !== undefined) {
		assertOwnOfferLink(update.tradeOfferUrl, owner.steamId);
		changes.tradeOfferUrl = update.tradeOfferUrl;
	}
	if (update.wants !== undefined) {
		changes.wants = resolveWants(await deps.catalog(), update.wants);
	}
	if (update.note !== undefined) {
		changes.note = update.note;
	}
	if (update.haves !== undefined) {
		changes.haves = await resolveHaves(
			deps,
			owner,
			update.haves,
			listing._id.toString()
		);
	}
	const updated = await Tf2ListingModel.findOneAndUpdate(
		asFilter<Tf2ListingDoc>({
			_id: listing._id,
			ownerId: owner.userId,
			status: LIVE_FILTER,
		}),
		{ $set: changes },
		{ returnDocument: "after" }
	).lean<Tf2ListingDoc>();
	if (!updated) {
		// Closed between the load and this update.
		throw closedError("listing");
	}
	return updated;
}

/** Before a bump, the listed items must still be in the owner's backpack. */
export async function verifyHavesStillOwned(
	deps: TradingDeps,
	listing: Tf2ListingDoc
): Promise<void> {
	await ownedItems(
		deps,
		listing.ownerSteamId,
		listing.haves.map((have) => have.assetId)
	);
}

/**
 * The browse filter, as the Outpost search read. side=have (default) finds
 * listings with a have that satisfies the search; side=want finds listings
 * with an item want the searched item would satisfy (attributes the search
 * leaves out match any want); side=any finds either.
 */
export function listingBrowseFilter(
	query: Pick<ListingBrowse, "ownerId" | "side" | "state">,
	search: ItemSearch
): FieldFilter {
	const filter = publicFilter(query.state, query.ownerId);
	if (isOpenSearch(search)) {
		return filter;
	}
	const have = { haves: { $elemMatch: satisfiesFilter("", search) } };
	const want = {
		wants: {
			$elemMatch: { kind: "item", ...acceptsFilter("item", search, "any") },
		},
	};
	if (query.side === "any") {
		return { ...filter, $or: [have, want] };
	}
	return { ...filter, ...(query.side === "want" ? want : have) };
}
