// The heads of Freak Fortress bosses (#4163): one item per boss, taken by the
// player who walks over the head a beaten boss left on the ground (titan-mvm).
// A boss is here under its name in data/freak_fortress_2/characters.cfg, and
// `name` is the one in its own cfg (tested): a boss without a row has no head.
import type { ItemQuality } from "./items";

export interface BossHead {
	/** The boss in characters.cfg, and the end of the item's `weaponKey`. */
	key: string;
	/** The boss's name in the game. */
	name: string;
	quality: ItemQuality;
}

/** Boss heads a player can keep on one UTC day. */
export const BOSS_HEADS_PER_DAY = 5;

export const BOSS_HEADS: readonly BossHead[] = [
	{ key: "saxtonhale", name: "Saxton Hale", quality: "Mythic" },
	{ key: "blitzkrieg", name: "The Blitzkrieg", quality: "Mythic" },
	{
		key: "hhh_hale",
		name: "Horseless Headless Horsemann Jr.",
		quality: "Legendary",
	},
	{ key: "graymann", name: "Gray Mann", quality: "Legendary" },
	{ key: "ninjaspy", name: "Ninja Spy", quality: "Legendary" },
	{ key: "vagineer_hale", name: "Vagineer", quality: "Epic" },
	{
		key: "brutal_sniper_hale",
		name: "Christian Brutal Sniper",
		quality: "Epic",
	},
	{ key: "easterbunny", name: "Easter Bunny", quality: "Epic" },
	{ key: "gentlespy", name: "GentleSpy", quality: "Epic" },
	{ key: "demopan", name: "Demopan", quality: "Epic" },
	{ key: "seeman", name: "Seeman", quality: "Rare" },
	{ key: "seeldier", name: "Seeldier", quality: "Rare" },
	{ key: "epicscout", name: "Epic Scout", quality: "Rare" },
];

export const bossHeadOf = (key: string | undefined): BossHead | undefined =>
	BOSS_HEADS.find((boss) => boss.key === key);

const LEADING_THE = /^The /;

/** "Saxton Hale Head", "Blitzkrieg Head". */
export const bossHeadName = ({ name }: BossHead): string =>
	`${name.replace(LEADING_THE, "")} Head`;

export const bossHeadText = ({ name }: BossHead): string =>
	`The head of ${name.replace(LEADING_THE, "the ")}, taken after the players beat this boss in Freak Fortress.`;
