// The bigger MvM Cash Packs (#1437): the MvM Cash Crate, Cart and Trolley (the
// sizes Large, Huge and Jackpot until #1625), next to the MvM Cash Pack of released-items.ts (#1074). A pack gives its share of the previous
// wave's cash or its minimum, whichever is higher; the plugin holds the same
// numbers as convars (titan_cashpack_<size>_share and _min). They go on sale
// with the rest of RELEASED_ITEMS once the game contract knows their functions.
import { StoreItemModel } from "@hype/db";

import { invalidateStoreCatalog } from "./catalog-cache";
import type { ReleasedItemDef } from "./released-items";

const UNRANKED =
	" It makes the run unranked for the whole team: no records, bonus XP or star chests.";

/** On Attack on Teufort the players can be on BLU (#4904). */
const USE =
	"Use it during setup or a running wave while you are on the players' team: RED, or BLU after a side vote on Attack on Teufort.";
/** What the texts said before. */
const OLD_USE = "Use it on RED during setup or a running wave.";

/** The shop text of a Cash Pack: `share` reads before "the cash ...". */
export const cashPackText = (
	share: string,
	minimum: number,
	unranked = UNRANKED,
	use = USE
): string => {
	const least = minimum.toLocaleString("en-US");
	return `MvM only. Gives you MvM credits at once: ${share} the cash the previous wave dropped, at least ${least} credits (wave 1 gives ${least}). ${use} One cash pack of any size per wave.${unranked} If the credits cannot be given, the item is refunded.`;
};

/** The same text as it was while it named RED only. */
export const oldCashPackText = (
	share: string,
	minimum: number,
	unranked = UNRANKED
): string => cashPackText(share, minimum, unranked, OLD_USE);

export const CASH_PACK_LARGE: ReleasedItemDef = {
	description: cashPackText("half of", 3000),
	function: "Item_MvMCashPackLarge",
	image: "art/items/mvm-cash-crate.webp",
	legacyId: 4021,
	name: "MvM Cash Crate",
	price: 6999,
	quality: "Rare",
	type: "Consumable",
};

export const CASH_PACK_HUGE: ReleasedItemDef = {
	description: cashPackText("all of", 10_000),
	function: "Item_MvMCashPackHuge",
	image: "art/items/mvm-cash-cart.webp",
	legacyId: 4022,
	name: "MvM Cash Cart",
	price: 14_999,
	quality: "Epic",
	type: "Consumable",
};

export const CASH_PACK_JACKPOT: ReleasedItemDef = {
	description: cashPackText("twice", 30_000),
	function: "Item_MvMCashPackJackpot",
	image: "art/items/mvm-cash-trolley.webp",
	legacyId: 4023,
	name: "MvM Cash Trolley",
	price: 34_999,
	quality: "Legendary",
	type: "Consumable",
};

export const BIG_CASH_PACKS: ReleasedItemDef[] = [
	CASH_PACK_LARGE,
	CASH_PACK_HUGE,
	CASH_PACK_JACKPOT,
];

/** The text the MvM Cash Pack was listed with, when its minimum was 100. */
export const OLD_CASH_PACK_TEXT =
	"MvM only. Gives you MvM credits at once: a quarter of the cash the previous wave dropped, at least 100 credits (wave 1 gives 100). Use it on RED during setup or a running wave, once per wave. If the credits cannot be given, the item is refunded.";

/** Each pack with its share and minimum, as `cashPackText` takes them. */
const PACK_TEXTS: readonly [string, string, number][] = [
	["Item_MvMCashPack", "a quarter of", 500],
	["Item_MvMCashPackLarge", "half of", 3000],
	["Item_MvMCashPackHuge", "all of", 10_000],
	["Item_MvMCashPackJackpot", "twice", 30_000],
];

/**
 * The Cash Packs already in the catalog (and their variants, which share the
 * function) get today's text: the right minimum, that the run becomes
 * unranked (#3763) and the team it works on (#4904). Only the exact old texts are replaced, so a staff edit
 * stays. Returns how many items changed.
 */
export async function fixCashPackText(): Promise<number> {
	const results = await Promise.all(
		PACK_TEXTS.map(([fn, share, minimum]) =>
			StoreItemModel.updateMany(
				{
					description: {
						$in: [
							OLD_CASH_PACK_TEXT,
							oldCashPackText(share, minimum, ""),
							oldCashPackText(share, minimum),
						],
					},
					function: fn,
				},
				{ $set: { description: cashPackText(share, minimum) } }
			)
		)
	);
	const changed = results.reduce((sum, r) => sum + r.modifiedCount, 0);
	if (changed > 0) {
		invalidateStoreCatalog();
	}
	return changed;
}

/** The first pictures of the bigger packs, by the pack that has a new one (#1625). */
const OLD_PICTURES: readonly [ReleasedItemDef, string][] = [
	[CASH_PACK_LARGE, "art/items/mvm-cash-pack-large.webp"],
	[CASH_PACK_HUGE, "art/items/mvm-cash-pack-huge.webp"],
	[CASH_PACK_JACKPOT, "art/items/mvm-cash-pack-jackpot.webp"],
];

/**
 * The bigger packs already in the catalog get the picture that fits their new
 * name (`renameCashPacks`). Only the first picture is replaced, so one staff
 * chose stays. Returns how many items changed.
 */
export async function fixCashPackPictures(): Promise<number> {
	const results = await Promise.all(
		OLD_PICTURES.map(([pack, old]) =>
			StoreItemModel.updateMany(
				{ function: pack.function, image: old },
				{ $set: { image: pack.image } }
			)
		)
	);
	const changed = results.reduce((sum, r) => sum + r.modifiedCount, 0);
	if (changed > 0) {
		invalidateStoreCatalog();
	}
	return changed;
}
