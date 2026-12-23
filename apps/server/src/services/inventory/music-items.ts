// Music items (#305, #932): the site's Christmas carols, rendered to loops and
// sold as Spawn Music (titan-effects spawnmusic.sp), Jingle Bells also as a
// Dispenser Music (dispenser.sp). The files and how they were made are in
// game/custom/christmas-music/CREDITS.md; they live on FastDL (releases
// content-20261222-christmas-music and content-20261222-christmas-carols),
// never in git. Like the meme sounds, an item goes on sale only once its file
// answers on FastDL.
//
// The Upgrade Station Music (#1448, titan-effects upgrademusic.sp) is TF2's own
// unused track. The game plays the copy every player already has, so it needs no
// file on FastDL and the site has nothing to play (STOCK_SOUNDS in the web's
// lib/item-sound-packs.ts).
import { StoreItemModel } from "@hype/db";

import {
	ensureSoundItems,
	type Fetcher,
	type SoundItemDef,
} from "./meme-sounds";
import { ensureReleasedItems } from "./released-items";

/** Legacy ids 4050-4052, between the meme sounds (4040-4049, 4056-4059). */
export const MUSIC_ITEM_FIRST_ID = 4050;
/** Legacy ids 4060 on: the carols of #932. */
export const CAROL_FIRST_ID = 4060;

/** "<sound>,<loop seconds>", as dispenser and spawn music read it. */
export const JINGLE_BELLS_FUNCTION = "xmas_jingle_bells,77.14";

/** The stock TF2 track (UPGRADEMUSIC_STOCK in upgrademusic.sp), 60.432 s. */
export const UPGRADE_MACHINE_FUNCTION = "tf_music_upgrade_machine,60.43";

/** Titan's own picture of The Lost Tune (scripts/item-art upgrade-music-scene.js). */
const LOST_TUNE_IMAGE = "art/items/upgrade-music-lost-tune.webp";

/** Spawn Music of one carol; `fn` is "<sound>,<loop seconds>". */
const spawnCarol = (
	legacyId: number,
	carol: string,
	fn: string
): SoundItemDef => ({
	description: `Loops ${carol}, played by the titan.tf Christmas band, for you while you are in your team's spawn room. It stops when you leave.`,
	function: fn,
	image: "images/items/rem.png",
	legacyId,
	name: `Spawn Music: ${carol} (Titan Christmas 2026)`,
	price: 14_999,
	quality: "Rare",
	type: "Spawn Music",
});

/** [carol, function], in legacy id order from CAROL_FIRST_ID: add new ones at the end. */
const CAROLS: readonly [carol: string, fn: string][] = [
	["Deck the Halls", "xmas_deck_the_halls,80.00"],
	["We Wish You a Merry Christmas", "xmas_we_wish_you,49.09"],
	["Joy to the World", "xmas_joy_to_the_world,60.00"],
	["Silent Night", "xmas_silent_night,60.00"],
	["O Christmas Tree", "xmas_o_christmas_tree,67.50"],
	["The First Noel", "xmas_first_noel,50.40"],
	["God Rest Ye Merry, Gentlemen", "xmas_god_rest_ye,86.90"],
];

export const MUSIC_ITEMS: SoundItemDef[] = [
	spawnCarol(MUSIC_ITEM_FIRST_ID, "Jingle Bells", JINGLE_BELLS_FUNCTION),
	{
		description:
			"Your Dispensers loop Jingle Bells, played by the titan.tf Christmas band, until they are destroyed or carried.",
		function: JINGLE_BELLS_FUNCTION,
		image: "images/items/dispenser_music_2.png",
		legacyId: MUSIC_ITEM_FIRST_ID + 1,
		name: "Dispenser Music: Jingle Bells (Titan Christmas 2026)",
		price: 9999,
		quality: "Uncommon",
		type: "Dispenser Theme",
	},
	{
		description:
			"Loops the Upgrade Station tune TF2 shipped but never played, for you while you are in an MvM upgrade station. It stops when you leave or the wave starts.",
		function: UPGRADE_MACHINE_FUNCTION,
		image: LOST_TUNE_IMAGE,
		legacyId: MUSIC_ITEM_FIRST_ID + 2,
		name: "Upgrade Station Music: The Lost Tune",
		price: 9999,
		quality: "Uncommon",
		type: "Upgrade Station Music",
	},
	...CAROLS.map(([carol, fn], i) => spawnCarol(CAROL_FIRST_ID + i, carol, fn)),
];

/** Whether the game plays the item from TF2's own files. */
const isStockTrack = (item: SoundItemDef): boolean =>
	item.function === UPGRADE_MACHINE_FUNCTION;

/**
 * Adds the music items the catalog is missing: the stock track at once, the
 * others when their files are on FastDL (ensureSoundItems). A Lost Tune from
 * before its own picture (#1448) gets it; a picture staff set stays.
 */
export async function ensureMusicItems(
	items: readonly SoundItemDef[] = MUSIC_ITEMS,
	fetcher: Fetcher = fetch
): Promise<number> {
	await StoreItemModel.updateOne(
		{ function: UPGRADE_MACHINE_FUNCTION, image: "images/items/rem.png" },
		{ $set: { image: LOST_TUNE_IMAGE } }
	);
	const stock = await ensureReleasedItems(items.filter(isStockTrack));
	const custom = items.filter((item) => !isStockTrack(item));
	return stock + (await ensureSoundItems(custom, fetcher));
}
