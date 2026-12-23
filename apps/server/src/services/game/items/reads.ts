// Read endpoints of the items domain (legacy titan/item/inventory/{inventory,
// chest,filter,search,inspect}.sp and titan/item/function/preview.sp):
// the grouped backpack page (type/rarity/search/chest filters, equipped flag
// for a preset), one inventory row with its item definition, and a public
// item definition for `/preview`.
//
// Text search uses escaped regexes only (the legacy SQL was injectable).

import { giftMarkText } from "@hype/contracts/item-origin";
import { paintLine } from "@hype/contracts/item-paint";
import { itemTypeExplanation } from "@hype/contracts/item-schema";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import { unusualLine } from "@hype/contracts/unusual-effects";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import type {
	InventoryItemDetailSchema,
	InventoryPageSchema,
	InventoryQuery,
	ItemDefSchema,
} from "@hype/game-contract";
import type { z } from "zod";
import {
	cleanDescription,
	escapeRegex,
	isSellable,
	keptLevel,
	sellPrice,
	slotsForType,
	withEffectFunctions,
} from "../../inventory";
import { giftViews, type OriginRead } from "../../inventory/item-gifts";
import type { ObjectId } from "../core/types";
import {
	type ItemDefLike,
	itemFields,
	itemRefFilter,
	slotKeyOfId,
} from "./common";

type Query = z.infer<typeof InventoryQuery>;

const CHEST_RE = /chest/i;
const FRAGMENT_RE = /fragment/i;

interface ItemDoc extends ItemDefLike {
	_id: ObjectId;
	description?: string | null;
	loadoutSlot?: number | null;
	price?: number | null;
	sale?: number | null;
}

export async function playerOf(steamId: string) {
	return await ProfileModel.findOne(
		{ steamId },
		{ gameSettings: 1, steamId: 1, userId: 1 }
	).lean();
}

function itemMatch(q: Query): Record<string, unknown> {
	const and: Record<string, unknown>[] = [];
	if (q.type) {
		and.push({ "item.type": { $regex: escapeRegex(q.type) } });
	}
	if (q.rarity) {
		and.push({ "item.quality": q.rarity });
	}
	const search = q.q?.trim();
	if (search) {
		and.push({
			$or: [
				{ "item.searchName": { $regex: escapeRegex(search.toUpperCase()) } },
				{ "item.type": { $options: "i", $regex: escapeRegex(search) } },
			],
		});
	}
	if (q.kind === "chest") {
		and.push(
			{ "item.type": "Miscellaneous" },
			{ "item.function": { $regex: CHEST_RE } },
			{ "item.function": { $not: FRAGMENT_RE } },
			{ "item.function": { $ne: "Item_StackOfChests" } }
		);
	}
	if (q.itemId) {
		const f = itemRefFilter(q.itemId);
		for (const [k, v] of Object.entries(f ?? { _id: null })) {
			and.push({ [`item.${k}`]: v });
		}
	}
	return and.length > 0 ? { $and: and } : {};
}

/** Grouped backpack page (one row per item, first copy's id, legacy type/name order). */
export async function inventoryPage(
	userId: ObjectId,
	preset: number,
	q: Query
): Promise<z.input<typeof InventoryPageSchema>> {
	const [result] = await InventoryItemModel.aggregate<{
		items: {
			_id: ObjectId;
			count: number;
			favourite: boolean;
			firstId: ObjectId;
			item: ItemDoc;
		}[];
		total: { n: number }[];
	}>([
		{ $match: { userId } },
		{
			$lookup: {
				as: "item",
				foreignField: "_id",
				from: StoreItemModel.collection.name,
				localField: "itemId",
			},
		},
		{ $unwind: "$item" },
		{ $match: itemMatch(q) },
		{ $sort: { _id: 1 } },
		{
			$group: {
				_id: "$itemId",
				count: { $sum: 1 },
				favourite: { $max: "$favourite" },
				firstId: { $first: "$_id" },
				item: { $first: "$item" },
			},
		},
		{ $sort: { "item.type": 1, "item.name": 1, _id: 1 } },
		{
			$facet: {
				items: [{ $skip: (q.page - 1) * q.limit }, { $limit: q.limit }],
				total: [{ $count: "n" }],
			},
		},
	]);
	const rows = result?.items ?? [];
	const equipped = new Set(
		(
			await LoadoutSlotModel.find(
				{ itemId: { $in: rows.map((r) => r._id) }, preset, userId },
				{ itemId: 1 }
			).lean()
		).map((r) => String(r.itemId))
	);
	const total = result?.total[0]?.n ?? 0;
	return {
		items: rows.map((r) => ({
			count: r.count,
			equipped: equipped.has(String(r._id)),
			favourite: Boolean(r.favourite),
			inventoryId: String(r.firstId),
			...itemFields(r.item),
		})),
		page: q.page,
		pages: Math.max(1, Math.ceil(total / q.limit)),
		preset,
		total,
	};
}

/** One owned inventory row with its item definition (legacy inspect panel). */
export async function inventoryDetail(
	userId: ObjectId,
	preset: number,
	inventoryId: string
): Promise<z.input<typeof InventoryItemDetailSchema> | null> {
	const row = await InventoryItemModel.findOne({
		_id: new mongoose.Types.ObjectId(inventoryId),
		userId,
	}).lean();
	const item = row
		? await StoreItemModel.findById(row.itemId).lean<ItemDoc>()
		: null;
	if (!(row && item)) {
		return null;
	}
	const [count, slots, [shown], [gift]] = await Promise.all([
		InventoryItemModel.countDocuments({ itemId: row.itemId, userId }),
		LoadoutSlotModel.find(
			{ itemId: row.itemId, preset, userId },
			{ slot: 1 }
		).lean(),
		withEffectFunctions(userId, [item]),
		giftViews([row.origin as OriginRead | null | undefined], {
			id: String(userId),
		}),
	]);
	// TF2's paint, effect and gift attributes (#1357, #1449, #1351) under the
	// text: "Paint Color: <name>", "Unusual Effect: <name>", "Gifted by
	// <player> · <date>".
	const unusual = unusualView(row.unusual);
	const description = [
		cleanDescription(item.description),
		row.paint ? paintLine(row.paint) : "",
		unusual ? unusualLine(unusual) : "",
		gift ? giftMarkText(gift) : "",
	]
		.filter(Boolean)
		.join("\n \n");
	const keysOf = (ids: number[]) =>
		ids.map(slotKeyOfId).filter((k): k is string => k !== null);
	return {
		count: Math.max(1, count),
		description,
		equipSlots: keysOf(slotsForType(item.type ?? "").map((s) => s.slot)),
		equippedSlots: keysOf(slots.map((s) => s.slot)),
		favourite: Boolean(row.favourite),
		inventoryId: String(row._id),
		level: keptLevel(row.level) ?? 0,
		preset,
		priceCents: Math.trunc(item.price ?? 0),
		sellable: !row.favourite && isSellable(item),
		sellPriceCents: sellPrice(item, row.paidPrice),
		typeExplanation: itemTypeExplanation(item.type) ?? "",
		...itemFields(shown ?? item),
	};
}

/** Public item definition by reference (legacy `/preview <id>`). */
export async function itemDefinition(
	ref: string
): Promise<z.input<typeof ItemDefSchema> | null> {
	const filter = itemRefFilter(ref);
	if (!filter) {
		return null;
	}
	const item = await StoreItemModel.findOne(filter).lean<ItemDoc>();
	if (!item) {
		return null;
	}
	return {
		description: cleanDescription(item.description),
		priceCents: Math.trunc(item.price ?? 0),
		...itemFields(item),
	};
}
