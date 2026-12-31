// Pictures and descriptions of the items that were made without one (#1078).
// Every place that shows an item (the catalog, shop, inventory, collection
// book, Discord bot) reads the one StoreItem table, so filling it there fixes
// them all:
//   - a medal gets its collection drawing (contracts/medal-items.ts);
//   - a type that shares one drawn picture (a name tag, a dye...) gets that
//     picture, which the site draws in the item's own words and colour;
//   - an item with painted art under its name gets that art
//     (contracts/named-item-art.ts);
//   - a Backbling that still has the store package it was made with gets the
//     picture of its own model (contracts/backblings.ts, #2021);
//   - a music track that still has the picture they all shared gets its own
//     (contracts/music-item-art.ts, #5173);
//   - an empty description of a name tag, a Chemistry Set or Battle Pass XP
//     says what the item does.
// A picture staff uploaded and a description staff wrote are kept, and an
// item no rule covers is left alone. New medals and sets get both when they
// are made; the rest (a name tag staff added without a picture) get them on
// the next run (jobs/pkg-core.ts, every 15 minutes). Idempotent.
import {
	BACKBLING_ITEM_TYPE,
	backblingOf,
	backblingPicture,
} from "@hype/contracts/backblings";
import {
	CHEMISTRY_RARITIES,
	CHEMISTRY_SET_TYPE,
	chemistrySetDescription,
	chemistrySetName,
} from "@hype/contracts/chemistry-rules";
import { NO_ITEM_PICTURE } from "@hype/contracts/items";
import { medalItemImage } from "@hype/contracts/medal-items";
import {
	musicItemPicture,
	SHARED_MUSIC_PICTURE,
} from "@hype/contracts/music-item-art";
import { tagFromItem } from "@hype/contracts/name-tags";
import { NAMED_ITEM_ART } from "@hype/contracts/named-item-art";
import { DRAWN_ITEM_IMAGES } from "@hype/contracts/workshop-item-image";
import { type mongoose, StoreItemModel } from "@hype/db";

import { invalidateItemCaches } from "../inventory/staff-items/audit";

type ObjectId = mongoose.Types.ObjectId;

const NAME_TAG_TYPES = new Set([
	"Limited Name Tag",
	"Name Tag",
	"Signature Name Tag",
]);

/** The picture all Backblings shared before each had its own. */
const BACKBLING_STAND_IN = "art/tf2/store-package.webp";

export interface ItemGapRow {
	description?: string | null;
	function?: string | null;
	image?: string | null;
	medalKey?: string | null;
	name?: string | null;
	quality?: string | null;
	type?: string | null;
}

export interface ItemGapFix {
	description?: string;
	image?: string;
}

function hasNoPicture({ image, type }: ItemGapRow): boolean {
	const path = image?.trim() ?? "";
	return (
		!path ||
		NO_ITEM_PICTURE.test(path) ||
		SHARED_MUSIC_PICTURE.test(path) ||
		(type === BACKBLING_ITEM_TYPE && path === BACKBLING_STAND_IN)
	);
}

function pictureOf(row: ItemGapRow): string | null {
	if (row.type === BACKBLING_ITEM_TYPE) {
		const backbling = backblingOf(row.function);
		return backbling ? backblingPicture(backbling.slug) : null;
	}
	if (row.medalKey) {
		return medalItemImage(row.medalKey);
	}
	return (
		musicItemPicture(row) ??
		DRAWN_ITEM_IMAGES[row.type ?? ""] ??
		NAMED_ITEM_ART[row.name ?? ""] ??
		null
	);
}

function chemistryDescription(row: ItemGapRow): string | null {
	const rarity = CHEMISTRY_RARITIES.find((r) => r === row.quality);
	const name = row.name ?? "";
	const prefix = rarity ? chemistrySetName(rarity, "") : "";
	if (!(rarity && name.startsWith(prefix) && name.length > prefix.length)) {
		return null;
	}
	return chemistrySetDescription(rarity, name.slice(prefix.length));
}

function descriptionOf(row: ItemGapRow): string | null {
	const type = row.type ?? "";
	const name = row.name ?? "";
	if (NAME_TAG_TYPES.has(type)) {
		const { text } = tagFromItem({ function: row.function, name });
		return text
			? `Shows "${text}" next to your name in game chat and on the site.`
			: null;
	}
	if (type === CHEMISTRY_SET_TYPE) {
		return chemistryDescription(row);
	}
	if (type === "Display" && name === "Battle Pass XP") {
		return "Used to level up your battle pass.";
	}
	return null;
}

/** What an item is missing and a rule can fill, null when nothing. */
export function itemGapFix(row: ItemGapRow): ItemGapFix | null {
	const fix: ItemGapFix = {};
	const picture = hasNoPicture(row) ? pictureOf(row) : null;
	if (picture) {
		fix.image = picture;
	}
	const description = row.description?.trim() ? null : descriptionOf(row);
	if (description) {
		fix.description = description;
	}
	return Object.keys(fix).length > 0 ? fix : null;
}

/** Gives every item without a picture or description the one of its kind. */
export async function fillItemGaps(): Promise<{ updated: number }> {
	const rows = await StoreItemModel.find(
		{
			$or: [
				{ image: null },
				{ image: "" },
				{ image: NO_ITEM_PICTURE },
				{ image: SHARED_MUSIC_PICTURE },
				{ image: BACKBLING_STAND_IN, type: BACKBLING_ITEM_TYPE },
				{ description: null },
				{ description: "" },
			],
		},
		{
			description: 1,
			function: 1,
			image: 1,
			medalKey: 1,
			name: 1,
			quality: 1,
			type: 1,
		}
	).lean<(ItemGapRow & { _id: ObjectId })[]>();
	const ops = rows.flatMap((row) => {
		const fix = itemGapFix(row);
		return fix
			? [{ updateOne: { filter: { _id: row._id }, update: { $set: fix } } }]
			: [];
	});
	if (ops.length === 0) {
		return { updated: 0 };
	}
	const result = await StoreItemModel.bulkWrite(ops);
	invalidateItemCaches();
	return { updated: result.modifiedCount };
}
