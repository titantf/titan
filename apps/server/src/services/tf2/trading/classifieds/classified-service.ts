// backpack.tf-style classifieds: buy orders name an item by spec, sell orders
// point at an asset in the owner's backpack, both priced in keys and metal
// (never money, credits or gems: the price schema has no other field).

import type {
	Classified,
	ClassifiedBrowse,
	ClassifiedInput,
	ClassifiedUpdate,
} from "@hype/contracts/tf2-trading/classified";
import { MAX_LIVE_CLASSIFIEDS } from "@hype/contracts/tf2-trading/classified";
import type { DescribedItem } from "@hype/contracts/tf2-trading/items";
import { MAX_NOTE_LENGTH } from "@hype/contracts/tf2-trading/posts";
import type { Tf2ClassifiedDoc } from "@hype/db";
import { Tf2ClassifiedModel } from "@hype/db";

import type { SteamActor } from "../access";
import type { TradingDeps } from "../deps";
import { assertAllowedText, closedError, Tf2TradingError } from "../errors";
import { describeSpec } from "../items/describe";
import { ownedItems } from "../items/owned";
import { presentItem } from "../items/present-item";
import type { FieldFilter, ItemSearch } from "../items/spec-query";
import { acceptsFilter, satisfiesFilter } from "../items/spec-query";
import { assertMaxLength } from "../limits";
import { assertOwnOfferLink } from "../posts/offer-link";
import {
	asFilter,
	assertLive,
	assertUnderLiveCap,
	enforceLiveCap,
	LIVE_FILTER,
	publicFilter,
} from "../posts/post-store";
import type { PostContext } from "../posts/present";
import { presentPost } from "../posts/present";

export function presentClassified(
	order: Tf2ClassifiedDoc,
	context: PostContext
): Classified {
	return {
		...presentPost(order, context),
		assetId: order.assetId ?? null,
		intent: order.intent,
		item: presentItem(order.item),
		price: { keys: order.price.keys, scrap: order.price.scrap },
		tradeOfferUrl: order.tradeOfferUrl ?? null,
	};
}

/** An order's note, held to the offer rule and its length cap. */
function assertOrderText(note: string | undefined): void {
	if (note !== undefined) {
		assertMaxLength(note, MAX_NOTE_LENGTH, "note");
		assertAllowedText(note, "note"); // SECURITY PASS: keys and metal only
	}
}

function onSaleError(name: string): Tf2TradingError {
	return new Tf2TradingError(
		409,
		"ASSET_ALREADY_ON_SALE",
		`${name} already has a live sell order`
	);
}

function findSellOrder(
	ownerId: string,
	assetId: string,
	exceptOrderId?: string
): Promise<Tf2ClassifiedDoc | null> {
	return Tf2ClassifiedModel.findOne(
		asFilter<Tf2ClassifiedDoc>({
			assetId,
			intent: "sell",
			ownerId,
			status: LIVE_FILTER,
			...(exceptOrderId ? { _id: { $ne: exceptOrderId } } : {}),
		})
	).lean<Tf2ClassifiedDoc>();
}

/** The owner's tradable item for a sell order, not on sale in another live order. */
async function resolveSellItem(
	deps: TradingDeps,
	owner: SteamActor,
	assetId: string
): Promise<DescribedItem> {
	// SECURITY PASS: the backpack read is the session user's own, never a client's Steam id
	const [owned] = await ownedItems(deps, owner.steamId, [assetId], "assetId");
	if (!owned) {
		throw new Tf2TradingError(
			409,
			"ITEM_UNAVAILABLE",
			`Asset ${assetId} is not in your Steam backpack`
		);
	}
	if (await findSellOrder(owner.userId, assetId)) {
		throw onSaleError(owned.name);
	}
	return {
		classes: owned.classes,
		iconUrl: owned.iconUrl,
		name: owned.name,
		spec: owned.spec,
	};
}

export async function createClassified(
	deps: TradingDeps,
	owner: SteamActor,
	input: ClassifiedInput
): Promise<Tf2ClassifiedDoc> {
	assertOrderText(input.note);
	if (input.tradeOfferUrl !== undefined) {
		assertOwnOfferLink(input.tradeOfferUrl, owner.steamId);
	}
	await assertUnderLiveCap("classified", owner.userId, MAX_LIVE_CLASSIFIEDS);
	const item =
		input.intent === "buy"
			? describeSpec(await deps.catalog(), input.spec)
			: await resolveSellItem(deps, owner, input.assetId);
	const now = deps.now();
	const created = (
		await Tf2ClassifiedModel.create({
			assetId: input.intent === "sell" ? input.assetId : null,
			bumpedAt: now,
			createdAt: now,
			intent: input.intent,
			item,
			note: input.note ?? "",
			ownerId: owner.userId,
			ownerSteamId: owner.steamId,
			price: input.price,
			tradeOfferUrl: input.tradeOfferUrl ?? null,
		})
	).toObject<Tf2ClassifiedDoc>();
	await enforceLiveCap(created, MAX_LIVE_CLASSIFIEDS);
	if (input.intent === "sell") {
		// Two sell orders sent at once both pass the check; the later one goes.
		const other = await findSellOrder(
			owner.userId,
			input.assetId,
			created._id.toString()
		);
		if (other && other._id.toString() < created._id.toString()) {
			await Tf2ClassifiedModel.deleteOne(
				asFilter<Tf2ClassifiedDoc>({ _id: created._id })
			);
			throw onSaleError(item.name);
		}
	}
	return created;
}

/** Applies an owner's edit to a live order they own (loaded by the caller). */
export async function updateClassified(
	owner: SteamActor,
	order: Tf2ClassifiedDoc,
	update: ClassifiedUpdate
): Promise<Tf2ClassifiedDoc> {
	assertLive(order);
	assertOrderText(update.note);
	if (update.tradeOfferUrl !== undefined) {
		assertOwnOfferLink(update.tradeOfferUrl, owner.steamId);
	}
	const changes: Partial<
		Pick<Tf2ClassifiedDoc, "note" | "price" | "tradeOfferUrl">
	> = {};
	if (update.note !== undefined) {
		changes.note = update.note;
	}
	if (update.price !== undefined) {
		changes.price = { keys: update.price.keys, scrap: update.price.scrap };
	}
	if (update.tradeOfferUrl !== undefined) {
		changes.tradeOfferUrl = update.tradeOfferUrl;
	}
	const updated = await Tf2ClassifiedModel.findOneAndUpdate(
		asFilter<Tf2ClassifiedDoc>({
			_id: order._id,
			ownerId: owner.userId,
			status: LIVE_FILTER,
		}),
		{ $set: changes },
		{ returnDocument: "after" }
	).lean<Tf2ClassifiedDoc>();
	if (!updated) {
		throw closedError("classified");
	}
	return updated;
}

/** Before a sell order is bumped, its item must still be in the backpack. */
export async function verifySellItemStillOwned(
	deps: TradingDeps,
	order: Tf2ClassifiedDoc
): Promise<void> {
	if (order.intent === "sell" && order.assetId) {
		await ownedItems(deps, order.ownerSteamId, [order.assetId], "assetId");
	}
}

/**
 * The browse filter: sell orders whose item satisfies the search and buy
 * orders the searched item would fill.
 */
export function classifiedBrowseFilter(
	query: Pick<ClassifiedBrowse, "intent" | "ownerId" | "state">,
	search: ItemSearch
): FieldFilter {
	const filter = publicFilter(query.state, query.ownerId);
	const sells = { intent: "sell", ...satisfiesFilter("item", search) };
	const buys = { intent: "buy", ...acceptsFilter("item", search, "any") };
	if (query.intent === "sell") {
		return { ...filter, ...sells };
	}
	if (query.intent === "buy") {
		return { ...filter, ...buys };
	}
	return { ...filter, $or: [sells, buys] };
}
