// Backblings (#332): things players wear on their back in game. Every model is
// one of TF2's own, so players download nothing. The item's `function` is the
// `slug` of a row here.
//
// The game's copy of these rows, with the same place on the back, is
// titan-effects/backbling.sp; the test scripts/game/backbling.test.ts keeps the
// two the same, so the site shows a backbling where the game puts it. A new
// backbling is a new row at the END of both: the row number gives the shop item
// its legacy id. It also needs its picture (`backblingPicture`) and its model
// file on the asset server (`backblingModelFile`).
//
// Pure data: web, native and the server import this file.

import type { WeaponClassId } from "./weapon-loadout";

/** The stored item type; the names of its items start with it. */
export const BACKBLING_ITEM_TYPE = "Backbling";

/** Its loadout slot (next free id after the voice line messages, 89 to 96). */
export const BACKBLING_SLOT_ID = 97;

export type BackblingQuality =
	"Common" | "Uncommon" | "Rare" | "Epic" | "Legendary";

/**
 * Where it sits, on the class model's "flag" attachment and in game units:
 * there x is the player's left, y is down and z is away from the back.
 */
export interface BackblingPlace {
	/** Degrees, turned as the game does it (AngleMatrix); the roll is 0. */
	pitch: number;
	/** Of the model's own size. */
	scale: number;
	x: number;
	y: number;
	yaw: number;
	/** From the back itself: the class's BACKBLING_BACK comes on top. */
	z: number;
}

/** A turn as x, y, z, w. */
export type BackblingTurn = readonly [number, number, number, number];

export interface Backbling {
	/** The game file. */
	model: string;
	/** The item's name after its type. */
	name: string;
	place: BackblingPlace;
	quality: BackblingQuality;
	/** The item's `function`. */
	slug: string;
	/**
	 * How the game's one animation of the model turns it, before its place
	 * does. The model file holds it at rest, without that turn.
	 */
	turn?: BackblingTurn;
}

type Row = readonly [
	slug: string,
	name: string,
	quality: BackblingQuality,
	model: string,
	place: readonly [
		scale: number,
		pitch: number,
		yaw: number,
		x: number,
		y: number,
		z: number,
	],
];

const ROWS: readonly Row[] = [
	[
		"traffic_cone",
		"Traffic Cone",
		"Common",
		"models/props_gameplay/orange_cone001.mdl",
		[0.6, -90, 90, 0, 14.3, 7.1],
	],
	[
		"bucket",
		"Metal Bucket",
		"Common",
		"models/props_2fort/metalbucket001.mdl",
		[0.75, -90, 90, 0, 12, 6.7],
	],
	[
		"milk_jug",
		"Milk Jug",
		"Common",
		"models/props_2fort/milkjug001.mdl",
		[0.5, -90, 90, 0, 14.3, 5.7],
	],
	[
		"wall_clock",
		"Wall Clock",
		"Uncommon",
		"models/props_spytech/wall_clock.mdl",
		[0.75, -90, 90, 0, 2, -1],
	],
	[
		"oil_drum",
		"Oil Drum",
		"Uncommon",
		"models/props_2fort/oildrum.mdl",
		[0.5, -90, 90, 0, 16.7, 7],
	],
	[
		"lantern",
		"Lantern",
		"Rare",
		"models/props_2fort/lantern001_off.mdl",
		[0.65, -90, 90, 0, 19.3, 3.1],
	],
	[
		"jack_o_lantern",
		"Jack-o'-lantern",
		"Rare",
		"models/props_halloween/jackolantern_01.mdl",
		[0.45, -90, 90, 0, 13.9, 8.4],
	],
	[
		"gargoyle",
		"Gargoyle",
		"Epic",
		"models/props_halloween/gargoyle_backpack.mdl",
		[0.6, -90, 90, 0, 14.1, 5.2],
	],
	[
		"great_sword",
		"Great Sword",
		"Legendary",
		"models/weapons/c_models/c_claymore/c_claymore.mdl",
		[0.9, -90, -125, -9.7, -11, 0.3],
	],
];

/** x to y, y to z and z to x: these two are made lying down. */
const UPRIGHT: BackblingTurn = [0.5, 0.5, 0.5, 0.5];
const TURNS: Readonly<Record<string, BackblingTurn>> = {
	gargoyle: UPRIGHT,
	great_sword: UPRIGHT,
};

export const BACKBLINGS: readonly Backbling[] = ROWS.map(
	([slug, name, quality, model, [scale, pitch, yaw, x, y, z]]) => ({
		model,
		name,
		place: { pitch, scale, x, y, yaw, z },
		quality,
		slug,
		turn: TURNS[slug],
	})
);

/** How far each class's back is from the attachment. */
export const BACKBLING_BACK = {
	demoman: -3,
	engineer: -5,
	heavy: -3,
	medic: 2,
	pyro: 4,
	scout: 1,
	sniper: -2,
	soldier: -4,
	spy: -5,
} as const satisfies Record<WeaponClassId, number>;

/** The backbling with this item `function`; none for any other text. */
export const backblingOf = (
	slug: string | null | undefined
): Backbling | undefined => BACKBLINGS.find((one) => one.slug === slug?.trim());

/** The picture path of its shop item. */
export const backblingPicture = (slug: string): string =>
	`art/items/backbling-${slug.replaceAll("_", "-")}.webp`;

/** Where the models are served from, made from the game's own files. */
const BACKBLING_MODEL_DIR = "/assets/tf2/backblings/";
const MDL = /\.mdl$/;

/** The served URL of its 3D model. */
export const backblingModelFile = ({ model }: Backbling): string =>
	`${BACKBLING_MODEL_DIR}${model.replaceAll("/", "__").replace(MDL, ".glb")}`;

/** Slug to name, for the list staff pick from. */
export const BACKBLING_NAMES: Record<string, string> = Object.fromEntries(
	BACKBLINGS.map(({ name, slug }) => [slug, name])
);

/** One of the slugs and nothing else: the game shows no other model. */
export const BACKBLING_FUNCTION_FORMAT = new RegExp(
	`^(?:${BACKBLINGS.map(({ slug }) => slug).join("|")})$`
);
