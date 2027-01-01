// Shared helpers of the store game domain: item lookup inside the event
// transaction and the `StoreItemRef` shape returned to the plugin.
import {
	InventoryItemModel,
	type mongoose,
	type StoreItem,
	StoreItemModel,
} from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";
import type { GrantedItem, StoreItemRef } from "@hype/game-contract";
import { cleanItemName } from "../../commerce/items";
import { NOT_WRAPPED } from "../../inventory/wrapped";
import { GameRejection } from "../core/errors";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";

export type StoreItemDoc = StoreItem & { _id: ObjectId };

const LEGACY_ID_RE = /^\d{1,10}$/;

/** Mongo filter of an `itemRef` (StoreItem `_id` or legacy id). */
export function itemRefFilter(ref: string): Record<string, unknown> {
	if (isObjectIdString(ref)) {
		return { _id: ref };
	}
	if (LEGACY_ID_RE.test(ref)) {
		return { legacyId: Number(ref) };
	}
	throw new GameRejection("INVALID_ITEM", `Invalid itemRef ${ref}`);
}

/** The item definition of `ref` (ITEM_NOT_FOUND when unknown). */
export async function loadItem(
	ctx: Pick<EventCtx, "session">,
	ref: string
): Promise<StoreItemDoc> {
	const item = await StoreItemModel.findOne(itemRefFilter(ref), null, {
		session: ctx.session,
	}).lean<StoreItemDoc>();
	if (!item) {
		throw new GameRejection("ITEM_NOT_FOUND", `Unknown item ${ref}`);
	}
	return item;
}

/** The plugin's reference of an item: its legacy id when it has one. */
export const itemRefOf = (item: { _id: unknown; legacyId?: unknown }) =>
	typeof item.legacyId === "number" ? String(item.legacyId) : String(item._id);

export function toItemRef(item: StoreItemDoc): StoreItemRef {
	return {
		function: item.function ?? "",
		itemId: String(item._id),
		itemRef: itemRefOf(item),
		name: cleanItemName(item.name ?? ""),
		quality: item.quality ?? "Common",
		type: item.type ?? "",
	};
}

export function toGranted(
	item: StoreItemDoc,
	inventoryId: ObjectId | string,
	steamId: string
): GrantedItem {
	return { ...toItemRef(item), inventoryId: String(inventoryId), steamId };
}

/** The acting player as the inventory services expect it. */
export function ownerOf(ctx: EventCtx): { steamId: string; userId: ObjectId } {
	if (!(ctx.steamId && ctx.userId)) {
		throw new GameRejection("NOT_PRESENT", "Player event without a player");
	}
	return { steamId: ctx.steamId, userId: ctx.userId };
}

/** Units of an item definition a user can use: a wrapped present (#1351) is none. */
export const countOwned = (
	ctx: Pick<EventCtx, "session">,
	userId: ObjectId,
	itemId: ObjectId | mongoose.Types.ObjectId
) =>
	InventoryItemModel.countDocuments(
		{ ...NOT_WRAPPED, itemId, userId },
		{ session: ctx.session }
	);

/** Item definitions by legacy id (missing ids are absent from the map). */
export async function itemsByLegacyId(
	ctx: Pick<EventCtx, "session">,
	legacyIds: readonly number[]
): Promise<Map<number, StoreItemDoc>> {
	const docs = await StoreItemModel.find(
		{ legacyId: { $in: [...new Set(legacyIds)] } },
		null,
		{ session: ctx.session }
	).lean<StoreItemDoc[]>();
	return new Map(docs.map((d) => [d.legacyId as number, d]));
}
