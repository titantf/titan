// Read endpoints of the items domain (legacy titan/item/inventory/{inventory,
// chest,filter,search,inspect}.sp and titan/item/function/preview.sp):
// the grouped backpack page (type/rarity/search/chest filters, equipped flag
// for a preset), one inventory row with its item definition, and a public
// item definition for `/preview`.
//
// Text search uses escaped regexes only (the legacy SQL was injectable).

import {
	type ItemWrapView,
	PRESENT_NAME,
	presentFrom,
} from "@hype/contracts/gift-wrap";
import { giftMarkText } from "@hype/contracts/item-origin";
import { paintLine } from "@hype/contracts/item-paint";
import { isKeepsakeItem } from "@hype/contracts/item-schema";
import { quoted, realNameLine } from "@hype/contracts/item-tags";
import { itemXpLine } from "@hype/contracts/item-xp-rules";
import { strangeLine } from "@hype/contracts/strange";
import { titleSizeLine } from "@hype/contracts/title-size";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import { unusualLine } from "@hype/contracts/unusual-effects";
import {
	InventoryItemModel,
	itemSearchFilter,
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
	keptLevel,
	sellPrice,
	slotsForItem,
	withEffectFunctions,
} from "../../inventory";
import { rolledName, wrapViews } from "../../inventory/copy-marks";
import { giftViews, type OriginRead } from "../../inventory/item-gifts";
import { itemExplanation } from "../../inventory/item-mode-lines";
import { shownLevelXp } from "../../inventory/item-xp";
import {
	isOwnRow,
	type NamedCopy,
	NOT_OWN,
	rowKey,
	rowKeyOf,
} from "../../inventory/own-rows";
import { copyStyles, styleRows } from "../../inventory/style-view";
import { sameStack, stackKey } from "../../inventory/unusual-stacks";
import { wornStacks } from "../../inventory/worn-stacks";
import type { ObjectId } from "../core/types";
import { backpackRows, KIND } from "./backpack-rows";
import {
	type ItemDefLike,
	itemFields,
	itemRefFilter,
	slotKeyOfId,
} from "./common";
import { namedCopy, ownCopies, tauntSystemOf, withEffect } from "./copy-names";

type Query = z.infer<typeof InventoryQuery>;

const CHEST_RE = /chest/i;
const FRAGMENT_RE = /fragment/i;

interface ItemDoc extends ItemDefLike {
	_id: ObjectId;
	description?: string | null;
	loadoutSlot?: number | null;
	price?: number | null;
	sale?: number | null;
	/** Of an awarded title: it can't be deleted (#2019). */
	titleKey?: string | null;
}

/** Said of an item that can never be deleted: the menu has no Delete key then. */
const keepsakeMark = (item: ItemDoc) =>
	isKeepsakeItem(item) ? { keepsake: true } : {};

export async function playerOf(steamId: string) {
	return await ProfileModel.findOne(
		{ steamId },
		{ gameSettings: 1, serverPresets: 1, steamId: 1, userId: 1 }
	).lean();
}

/**
 * A present (#1351), as the game shows it to everyone, its wrapper too: what is
 * inside stays a surprise until its owner unwraps it on the website. Without
 * an item reference it cannot be previewed or matched to a loadout slot.
 */
const PRESENT_FIELDS = {
	function: "",
	itemRef: "",
	name: PRESENT_NAME,
	quality: "Uncommon",
	type: "Present",
} as const;

/** The item of a backpack row, with what the row's copies add to it. */
const rowItem = (item: ItemDoc, copy: NamedCopy) => ({
	...namedCopy(itemFields(item), copy),
	...tauntSystemOf(copy.unusual),
	...keepsakeMark(item),
});

/** Copies that are no present: a filter would tell what is inside one. */
const UNWRAPPED = { "wrap.by": null };

/** The catalog filter of a page; null when it shows every item. */
function itemMatch(q: Query): Record<string, unknown> | null {
	const and: Record<string, unknown>[] = [];
	if (q.type) {
		and.push({ type: { $regex: escapeRegex(q.type) } });
	}
	if (q.rarity) {
		and.push({ quality: q.rarity });
	}
	const search = q.q?.trim();
	if (search) {
		and.push({
			$or: [
				itemSearchFilter(search),
				{ type: { $options: "i", $regex: escapeRegex(search) } },
			],
		});
	}
	if (q.kind === "chest") {
		and.push(
			{ type: "Miscellaneous" },
			{ function: { $regex: CHEST_RE } },
			{ function: { $not: FRAGMENT_RE } },
			{ function: { $ne: "Item_StackOfChests" } }
		);
	}
	if (q.itemId) {
		and.push(itemRefFilter(q.itemId) ?? { _id: null });
	}
	return and.length > 0 ? { $and: and } : null;
}

/**
 * Grouped backpack page (one row per item and Unusual effect, first copy's id,
 * legacy type/name order). Selling or deleting a row takes that first copy, so
 * an Unusual one is never in the plain row (#1724); it comes after it: the
 * plugin keeps the last effect it reads of a taunt. `order=unusual` puts the
 * Unusual rows first, for a list to pick from. The filter picks catalog
 * items first, and the copies are counted without reading each of them
 * (./backpack-rows.ts), however many a player has (#1467, #4615). Presents
 * from other players are one row, first, then those the player wrapped, a row
 * for each item inside (#1778), and no filter finds them (#1351). A copy with a
 * name, a text or kills of its own is a row of its own, after the plain ones.
 */
export async function inventoryPage(
	userId: ObjectId,
	preset: number,
	q: Query
): Promise<z.input<typeof InventoryPageSchema>> {
	const filter = itemMatch(q);
	const wanted = filter
		? await StoreItemModel.find(filter, { _id: 1 }).lean<{ _id: ObjectId }[]>()
		: null;
	const all = await backpackRows(
		{
			items: wanted?.map((item) => item._id),
			unusualOnly: q.kind === "unusual",
			userId,
		},
		q.order === "unusual"
	);
	const rows = all.slice((q.page - 1) * q.limit, q.page * q.limit);
	const itemIds = rows.flatMap((r) => r.item ?? []);
	const [docs, worn, own] = await Promise.all([
		StoreItemModel.find({ _id: { $in: itemIds } }).lean<ItemDoc[]>(),
		wornStacks(userId, preset, itemIds),
		ownCopies(rows.flatMap((r) => r.own ?? [])),
	]);
	const itemById = new Map(docs.map((item) => [String(item._id), item]));
	const equipped = new Set(worn.map((w) => w.stack));
	return {
		items: rows.flatMap((r) => {
			const item = itemById.get(String(r.item));
			const plain = r.kind === KIND.plain;
			if (plain && !item) {
				return [];
			}
			return [
				{
					count: r.count,
					equipped:
						plain &&
						equipped.has(rowKey(stackKey(r.item, r.unusual, r.shiny), r.own)),
					favourite: r.favourite,
					inventoryId: String(r.firstId),
					...(item && plain
						? rowItem(item, own.get(String(r.own)) ?? r)
						: PRESENT_FIELDS),
				},
			];
		}),
		page: q.page,
		pages: Math.max(1, Math.ceil(all.length / q.limit)),
		preset,
		total: all.length,
	};
}

/**
 * A present in the inspect panel: who it is from and nothing about the item, or
 * what is inside for the player who wrapped it and still has it (#1778).
 */
async function presentDetail(
	userId: ObjectId,
	preset: number,
	row: {
		_id: ObjectId;
		itemId: ObjectId;
		shiny?: boolean | null;
		unusual?: number | null;
	},
	wrap: ItemWrapView,
	item: ItemDoc
): Promise<z.input<typeof InventoryItemDetailSchema>> {
	const count = await InventoryItemModel.countDocuments(
		wrap.self
			? {
					...sameStack(row.unusual, row.shiny),
					itemId: row.itemId,
					userId,
					"wrap.by": userId,
				}
			: { userId, "wrap.by": { $nin: [null, userId] } }
	);
	const inside = withEffect(itemFields(item), row).name;
	return {
		count: Math.max(1, count),
		description: wrap.self
			? `You wrapped this. Only you can see what is inside: ${inside}. Send it or unwrap it in your inventory on the website.`
			: `${presentFrom(wrap)}. Unwrap it in your inventory on the website to see what is inside.`,
		equipSlots: [],
		equippedSlots: [],
		favourite: false,
		inventoryId: String(row._id),
		level: 0,
		preset,
		priceCents: 0,
		sellable: false,
		sellPriceCents: 0,
		typeExplanation: "",
		...PRESENT_FIELDS,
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
	const [wrap] = await wrapViews([row], { id: String(userId) });
	if (wrap) {
		return await presentDetail(userId, preset, row, wrap, item);
	}
	const [count, worn, [shown], [gift], [styles]] = await Promise.all([
		isOwnRow(row)
			? 1
			: InventoryItemModel.countDocuments({
					...UNWRAPPED,
					...NOT_OWN,
					...sameStack(row.unusual, row.shiny),
					itemId: row.itemId,
					userId,
				}),
		wornStacks(userId, preset, [row.itemId]),
		withEffectFunctions(userId, [item]),
		giftViews([row.origin as OriginRead | null | undefined], {
			id: String(userId),
		}),
		copyStyles([{ copy: row, item }], String(userId), true),
	]);
	const rows = styleRows(styles);
	// TF2's paint, effect and gift attributes (#1357, #1449, #1351) and the
	// size of a resized title (#1676) under the text: "Paint Color: <name>",
	// "Title Size: 125%", "Unusual Effect: <name>", "Gifted by
	// <player> · <date>". A copy its owner named (#1358) says its real name first.
	// How far an item that gains levels is (#300) comes right after its text.
	const unusual = unusualView(row.unusual);
	const level = keptLevel(row.level) ?? 0;
	const levelXp = shownLevelXp(row, item);
	const description = [
		row.customName
			? realNameLine(rolledName(row.weapon) ?? item.name ?? "")
			: "",
		row.customText ? quoted(row.customText.text) : "",
		cleanDescription(item.description),
		levelXp === null ? "" : itemXpLine({ level, xp: levelXp }),
		row.strange ? strangeLine(row.strange) : "",
		row.paint ? paintLine(row.paint) : "",
		row.titleSize ? titleSizeLine(row.titleSize.percent) : "",
		unusual ? unusualLine(unusual) : "",
		gift ? giftMarkText(gift) : "",
	]
		.filter(Boolean)
		.join("\n \n");
	const stack = rowKeyOf(row);
	const keysOf = (ids: number[]) =>
		ids.map(slotKeyOfId).filter((k): k is string => k !== null);
	return {
		count: Math.max(1, count),
		description,
		equipSlots: keysOf(slotsForItem(item).map((s) => s.slot)),
		equippedSlots: keysOf(
			worn.filter((w) => w.stack === stack).map((w) => w.slot)
		),
		favourite: Boolean(row.favourite),
		inventoryId: String(row._id),
		...keepsakeMark(item),
		level,
		preset,
		priceCents: Math.trunc(item.price ?? 0),
		sellable: !row.favourite && sellPrice(item, row.paidPrice) > 0,
		sellPriceCents: sellPrice(item, row.paidPrice),
		// The styles this copy offers (#1678), for the picker in !inventory.
		...(rows.length > 0 ? { styles: rows } : {}),
		typeExplanation: itemExplanation(item) ?? "",
		...namedCopy(itemFields(shown ?? item), row),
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
