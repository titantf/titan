// Mini hats (#1998): TF2 hats for a pet and for Engineer buildings, one item
// type for both. Up to three stand on each other on the owner's pet, and up to
// three on each of their buildings. Every model is one of TF2's own, so players
// download nothing. The item's `function` is the `slug` of a row here.
//
// A row has the hat's size in game units, measured from its model: `x` and `y`
// are the middle of its lower half, `base` its lowest point, `height` its
// height, and `fit` how big it is on a stand one unit wide. `miniHatTower`
// makes a stack of them. The game's copy of the rows and of that sum is
// include/titan/minihats.inc, and scripts/game/mini-hats.test.ts keeps the two
// the same. A new hat is a new row at the END of both: the row number gives the
// shop item its legacy id. Its name goes in ./mini-hat-names.
//
// Hats for the player's avatar on the website are another thing (./wardrobe).
//
// Pure data and functions: web, native and the server import this file. On the
// web, take the type and the slots from ./mini-hat-type and the names from
// ./mini-hat-names: this list is 2 KB in every page that imports it.

import { MINI_HAT_NAMES, type MiniHatSlug } from "./mini-hat-names";
import { MINI_HAT_LIMIT } from "./mini-hat-type";

export { MINI_HAT_FUNCTION_FORMAT, MINI_HAT_NAMES } from "./mini-hat-names";
export {
	BUILDING_HAT_SLOT_IDS,
	BUILDING_HAT_SLOT_LABEL,
	isMiniHatSlot,
	isMiniHatType,
	MINI_HAT_ITEM_TYPE,
	MINI_HAT_LIMIT,
	MINI_HAT_SLOT_IDS,
	PET_HAT_SLOT_IDS,
	PET_HAT_SLOT_LABEL,
} from "./mini-hat-type";

export type MiniHatQuality =
	"Common" | "Uncommon" | "Rare" | "Epic" | "Legendary";

export interface MiniHat {
	/** The lowest point of the model. */
	base: number;
	/** Its size on a stand one unit wide. */
	fit: number;
	height: number;
	/** The game file. */
	model: string;
	/** The item's name after its type: the hat's name in TF2. */
	name: string;
	quality: MiniHatQuality;
	/** The item's `function`. */
	slug: MiniHatSlug;
	/** The middle of its lower half. */
	x: number;
	y: number;
}

type Row = readonly [
	slug: MiniHatSlug,
	quality: MiniHatQuality,
	model: string,
	x: number,
	y: number,
	base: number,
	height: number,
	fit: number,
];

// biome-ignore format: one hat a line, as in the game's copy.
const ROWS: readonly Row[] = [
	["dueler", "Common", "models/player/items/all_class/dueler_spy.mdl", 2.21, -0.02, 1.15, 18.98, 0.0685],
	["gifting_man", "Common", "models/player/items/all_class/generous_spy.mdl", 1.93, 0.62, -0.92, 23.99, 0.0542],
	["philateler", "Common", "models/player/items/all_class/stamper_spy.mdl", 2.15, -0.02, 1.47, 15.58, 0.0797],
	["bounty_hat", "Uncommon", "models/player/items/all_class/treasure_hat_01_spy.mdl", 2.69, 0.08, 3.24, 10.1, 0.0883],
	["treasure_hat", "Rare", "models/player/items/all_class/treasure_hat_02_spy.mdl", 2.69, 0.08, 3.24, 10.9, 0.0883],
	["point_and_shoot", "Uncommon", "models/player/items/all_class/trn_wiz_hat_soldier.mdl", 1.83, 0, 1.08, 19.24, 0.0676],
	["headsplitter", "Rare", "models/player/items/all_class/headsplitter_demo.mdl", 0.2, -1.87, 6.32, 6.88, 0.1402],
	["killer_exclusive", "Common", "models/player/items/all_class/pcg_hat_medic.mdl", 1.7, 0, 2.46, 5.96, 0.1076],
	["munitionne", "Rare", "models/player/items/all_class/sd_rocket_sniper.mdl", 0.38, -0.5, 5.41, 10.22, 0.1058],
	["voodoo_juju", "Uncommon", "models/player/items/all_class/voodoojuju_hat_spy.mdl", -1.19, 0.04, 76.92, 9.23, 0.0963],
	["wiki_cap", "Epic", "models/player/items/all_class/wikicap_spy.mdl", 2.11, -0.01, 2.71, 5.3, 0.1316],
	["crones_dome", "Uncommon", "models/workshop/player/items/all_class/witchhat/witchhat_heavy.mdl", -0.12, 0.09, -3.89, 14.9, 0.0585],
	["world_traveler", "Rare", "models/player/items/all_class/world_traveller_medic.mdl", 1.36, -0.01, 1.97, 8.7, 0.0744],
	["antlers", "Common", "models/player/items/all_class/xms_antlers_heavy.mdl", 3.04, 0, 4.55, 9.5, 0.0859],
	["bmoc", "Uncommon", "models/player/items/all_class/xms_santa_hat_scout.mdl", 1.17, 0.97, 1.45, 8.47, 0.1198],
	["head_of_steam", "Uncommon", "models/player/items/all_class/xms_steamwhistle_spy.mdl", 1.5, -0.42, 4.33, 11.47, 0.1133],
	["undeniable_wealth", "Legendary", "models/player/items/soldier/treasure_hat_oct.mdl", -3.65, 0.54, -1.5, 16.06, 0.0641],
	["conspiracy_cap", "Common", "models/player/items/all_class/all_class_reddit_scout_hat.mdl", -0.44, 0.04, 7.27, 7.61, 0.1708],
	["ebenezer", "Uncommon", "models/player/items/all_class/xms_winter_joy_hat_scout.mdl", 0.67, -0.09, 2.96, 6.85, 0.1028],
	["slight_return", "Rare", "models/player/items/demo/demo_bonehat.mdl", 0.73, 0.12, 0.14, 13.38, 0.0972],
	["lofi_longwave", "Rare", "models/player/items/demo/hardhat_tower.mdl", 1.93, -0.02, 2.73, 12.96, 0.1003],
	["summer_hat", "Common", "models/player/items/heavy/summer_hat_heavy.mdl", 2.11, -0.04, 3.53, 5.61, 0.1071],
	["proof_of_purchase", "Uncommon", "models/player/items/demo/veteran_hat.mdl", 1.15, 0, 2.23, 6.51, 0.0869],
	["engineers_cap", "Common", "models/player/items/engineer/engineer_train_hat.mdl", 2.4, 0, 2.57, 5.84, 0.1229],
	["aperture_hard_hat", "Common", "models/player/items/engineer/hardhat.mdl", 2.21, 1.24, 3.65, 6.13, 0.1096],
	["towering_pillar", "Legendary", "models/player/items/engineer/hat_first_nr.mdl", 1.33, 0.08, 3.95, 18.52, 0.0702],
	["noble_amassment", "Epic", "models/player/items/engineer/hat_second_nr.mdl", 1.33, 0.08, 3.95, 15.06, 0.0863],
	["modest_pile", "Rare", "models/player/items/engineer/hat_third_nr.mdl", 1.23, -0.02, 3.95, 6.25, 0.1149],
	["tin_1000", "Rare", "models/player/items/mvm_loot/engineer/robo_engy_hat.mdl", -0.26, 0, 69.46, 9.36, 0.1056],
	["steel_toe", "Epic", "models/player/items/pyro/boot_hat.mdl", 2.61, 0.18, 2.71, 15.58, 0.0834],
	["bloodhound", "Uncommon", "models/player/items/sniper/pn2_samhat_sniper.mdl", -3.81, 0, 80.54, 11.47, 0.0782],
	["slope_scopers", "Uncommon", "models/player/items/soldier/soldier_skihat_s1.mdl", 0.11, 0.02, -2.3, 9.25, 0.1405],
	["max_head", "Epic", "models/player/items/medic/medic_ttg_max.mdl", 1.69, 0, 3.29, 11.48, 0.1132],
	["cheaters_lament", "Legendary", "models/player/items/all_class/all_halo.mdl", 0.15, 0.04, 5.97, 4.36, 0.1784],
	["ghostly_gibus", "Common", "models/player/items/all_class/ghostly_gibus_scout.mdl", 0.79, 0.27, 3.05, 11.3, 0.115],
];

export const MINI_HATS: readonly MiniHat[] = ROWS.map(
	([slug, quality, model, x, y, base, height, fit]) => ({
		base,
		fit,
		height,
		model,
		name: MINI_HAT_NAMES[slug],
		quality,
		slug,
		x,
		y,
	})
);

const BY_SLUG = new Map<string, MiniHat>(
	MINI_HATS.map((hat) => [hat.slug, hat])
);

/** The hat an item's `function` names, or null. */
export const miniHatOf = (slug: string | null | undefined): MiniHat | null =>
	BY_SLUG.get(slug ?? "") ?? null;

/** The part of its height a hat sinks into what it stands on. */
export const MINI_HAT_SINK = 0.12;

/** One hat of a stack: its size, and how far its model's origin is above the stand. */
export interface StackedMiniHat {
	hat: MiniHat;
	scale: number;
	z: number;
}

/** The hats on a stand `width` wide, the lowest first. */
export function miniHatTower(
	hats: readonly MiniHat[],
	width: number
): StackedMiniHat[] {
	let top = 0;
	return hats.slice(0, MINI_HAT_LIMIT).map((hat) => {
		const scale = width * hat.fit;
		const z = top - (MINI_HAT_SINK * hat.height + hat.base) * scale;
		top += hat.height * scale * (1 - 2 * MINI_HAT_SINK);
		return { hat, scale, z };
	});
}
