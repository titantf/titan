// The fourteen files of the TF2 item data (#1404), what each must look like
// and the lists inside them. The job that reads the game files sends them,
// the server checks them (./data-check.ts) and serves them.
//
// The shapes are strict about every field a reader uses and let unknown
// fields through, so a new field does not need a server release first.

import { z } from "zod";

import { TF2_CLASSES } from "../tf2-trading/item-spec";
import { CATALOG_SLOTS, TRADE_GOOD_KINDS } from "../tf2-trading/items";
import {
	EFFECT_KINDS,
	type EffectKind,
	SKINS_FILE,
	skinEntrySchema,
	TAUNTS_FILE,
	UNUSUALS_FILE,
} from "./skin";

export const TRADE_GOODS_FILE = "trade-goods.json";
export const EFFECTS_FILE = "effects.json";
const classFile = (tf2Class: string) => `items-${tf2Class}.json`;

/** Every file of one publish, in a fixed order. */
export const TF2_DATA_FILES: readonly string[] = [
	...TF2_CLASSES.map(classFile),
	TRADE_GOODS_FILE,
	EFFECTS_FILE,
	SKINS_FILE,
	TAUNTS_FILE,
	UNUSUALS_FILE,
];

/** Files the server reads itself and never hands out (#1337). */
export const PRIVATE_TF2_DATA_FILES: readonly string[] = [TRADE_GOODS_FILE];

/** Folder of the item pictures in the media bucket. */
export const TF2_PICTURE_PREFIX = "tf2/";

const MAX_TEXT = 200;

/**
 * A path under the asset folder: plain folder and file names only. A name
 * never starts with a dot, so there is no way up and no address in it.
 */
const ASSET_PATH = /^[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/;
const PICTURE_FILE = /\.(?:png|webp)$/;
const NO_CONTROL_CHARACTERS = /^\P{Cc}*$/u;

const isAssetPath = (value: string): boolean =>
	value.length <= MAX_TEXT && ASSET_PATH.test(value);

/** An icon path as in items-<class>.json, or a picture on our own bucket. */
function isPicture(value: string, pictureBase: string | null): boolean {
	if (isAssetPath(value)) {
		return true;
	}
	if (!(pictureBase && value.startsWith(pictureBase))) {
		return false;
	}
	const path = value.slice(pictureBase.length);
	return isAssetPath(path) && PICTURE_FILE.test(path);
}

const text = z
	.string()
	.max(MAX_TEXT)
	.regex(NO_CONTROL_CHARACTERS, "Has control characters");
const name = text.min(1);
const assetPath = z.string().refine(isAssetPath, "Not a path of the assets");
/**
 * A style's model. Empty while the site has no 3D model of that style: the
 * stage then shows none, where a missing field would show the item's own.
 */
const styleModel = z
	.string()
	.refine(
		(value) => value === "" || isAssetPath(value),
		"Not a path of the assets"
	);
const word = z.string().regex(/^\w{1,40}$/, "Not a plain word");
const defindex = z.number().int().min(0).max(1_000_000);
const bodyGroups = z.record(word, z.number().int().min(0).max(255));
const styleKey = z.string().regex(/^\d{1,4}$/, "Not a style number");
/** An item, skin or effect id as a JSON key. */
const idKey = z.string().regex(/^(?:0|[1-9]\d{0,6})$/, "Not an id");
const version = z.number().int().min(1).max(1000);

/** The entry and file shapes, for pictures under `pictureBase` (null = none). */
function shapes(pictureBase: string | null) {
	const picture = z
		.string()
		.refine((value) => isPicture(value, pictureBase), "Not a picture of ours");
	const classItem = z.looseObject({
		a: word.optional(),
		b: bodyGroups.optional(),
		i: picture,
		m: assetPath.optional(),
		n: name,
		/** 1 while the site has no 3D model of it yet. */
		nm: z.literal(1).optional(),
		s: z.enum(CATALOG_SLOTS),
		st: z
			.record(
				styleKey,
				z.looseObject({ b: bodyGroups.optional(), m: styleModel.optional() })
			)
			.optional(),
		w: z.literal(1).optional(),
		x: assetPath.optional(),
	});
	const tradeGood = z.looseObject({
		icon: picture.nullable(),
		kind: z.enum(TRADE_GOOD_KINDS),
		name,
		tradable: z.boolean(),
	});
	const skin = z.looseObject({
		...skinEntrySchema.shape,
		name,
		picture: picture.nullable(),
		pictures: z.record(idKey, picture).optional(),
		warPaint: defindex.optional(),
		weapons: z.array(defindex).max(500),
	});
	const legacySkin = z.looseObject({ skin: defindex, weapon: defindex });
	const taunt = z.looseObject({
		classes: z.array(z.enum(TF2_CLASSES)).min(1).max(TF2_CLASSES.length),
		name,
		picture: picture.nullable(),
	});
	return { classItem, legacySkin, skin, taunt, tradeGood };
}

/** One list inside a file: entries by id. */
export interface Tf2DataList {
	entry: z.ZodType;
	file: string;
	/** Fewer entries than this is never a real list of the game. */
	floor: number;
	/** Name of the list in reasons and records: "skins.json legacy". */
	id: string;
	/** The field holding the list; null when the file itself is the list. */
	key: string | null;
}

export interface Tf2DataRules {
	files: ReadonlyMap<string, z.ZodType>;
	lists: readonly Tf2DataList[];
}

const MIN_CLASS_ITEMS = 1000;
const MIN_TRADE_GOODS = 50;
const MIN_EFFECTS = 100;
const MIN_SKINS = 100;
const MIN_TAUNTS = 100;
/**
 * Build 11345174 has 366 effects for hats and 209 for taunts, the blue halves
 * of team-coloured ones not counted.
 * Weapons have four in all: Hot, Isotope, Cool and Energy Orb.
 */
const MIN_EFFECTS_OF_KIND: Readonly<Record<EffectKind, number>> = {
	hat: 300,
	taunt: 180,
	weapon: 4,
};

/**
 * What every file must look like. `pictureBase` is the public address of the
 * bucket's tf2/ folder with a slash at the end; null when there is no bucket,
 * and then no picture may be a web address.
 */
export function tf2DataRules(pictureBase: string | null): Tf2DataRules {
	const { classItem, legacySkin, skin, taunt, tradeGood } = shapes(pictureBase);
	const files = new Map<string, z.ZodType>();
	const lists: Tf2DataList[] = [];
	for (const tf2Class of TF2_CLASSES) {
		const file = classFile(tf2Class);
		files.set(
			file,
			z.looseObject({
				class: z.literal(tf2Class),
				items: z.record(idKey, classItem),
				stock: z.partialRecord(z.enum(CATALOG_SLOTS), defindex),
				v: version,
			})
		);
		lists.push({
			entry: classItem,
			file,
			floor: MIN_CLASS_ITEMS,
			id: file,
			key: "items",
		});
	}
	files.set(
		TRADE_GOODS_FILE,
		z.looseObject({ items: z.record(idKey, tradeGood) })
	);
	// The game names one effect with nothing at all.
	files.set(EFFECTS_FILE, z.record(idKey, text));
	files.set(
		SKINS_FILE,
		z.looseObject({
			legacy: z.record(idKey, legacySkin),
			skins: z.record(idKey, skin),
			v: z.literal(1),
		})
	);
	files.set(
		TAUNTS_FILE,
		z.looseObject({ items: z.record(idKey, taunt), v: z.literal(1) })
	);
	files.set(
		UNUSUALS_FILE,
		z.looseObject({
			hat: z.record(idKey, name),
			taunt: z.record(idKey, name),
			v: z.literal(1),
			weapon: z.record(idKey, name),
		})
	);
	lists.push(
		{
			entry: tradeGood,
			file: TRADE_GOODS_FILE,
			floor: MIN_TRADE_GOODS,
			id: TRADE_GOODS_FILE,
			key: "items",
		},
		{
			entry: text,
			file: EFFECTS_FILE,
			floor: MIN_EFFECTS,
			id: EFFECTS_FILE,
			key: null,
		},
		{
			entry: skin,
			file: SKINS_FILE,
			floor: MIN_SKINS,
			id: SKINS_FILE,
			key: "skins",
		},
		{
			entry: legacySkin,
			file: SKINS_FILE,
			floor: 0,
			id: `${SKINS_FILE} legacy`,
			key: "legacy",
		},
		{
			entry: taunt,
			file: TAUNTS_FILE,
			floor: MIN_TAUNTS,
			id: TAUNTS_FILE,
			key: "items",
		},
		...EFFECT_KINDS.map((kind) => ({
			entry: name,
			file: UNUSUALS_FILE,
			floor: MIN_EFFECTS_OF_KIND[kind],
			id: `${UNUSUALS_FILE} ${kind}`,
			key: kind,
		}))
	);
	return { files, lists };
}
