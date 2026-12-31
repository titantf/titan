// The Weapondex (#4586): every weapon that can be found, unboxed or that a
// robot of our missions carries, once each. Plain types and paths, no zod: the
// website imports this file. The answers of /api/weapons* have their schemas
// in ./dex-schemas.
import type { ItemStat } from "../item-details";
import type { RobotClass, WeaponSlot } from "../mvm/robot-loadout";
import { petSlug } from "../pets/picture";
import type { RandomWeaponTier } from "../random-weapons";

/** The Weapondex on the website; the page of each weapon is below it. */
export const WEAPONDEX_PATH = "/weapons";

const ACCENTS = /\p{Diacritic}/gu;

/** "Claidheamh Mòr" is "claidheamh-mor": the address of its page. */
export const weaponSlug = (name: string): string =>
	petSlug(name.normalize("NFD").replace(ACCENTS, ""));

export const weaponPagePath = ({ name }: { name: string }): string =>
	`${WEAPONDEX_PATH}/${weaponSlug(name)}`;

/** "#018": TF2's own number of the weapon, which never changes. */
export const weaponDexNumber = (id: number): string =>
	`#${String(id).padStart(3, "0")}`;

/** Where a weapon is from: random finds and chests, or robots of missions. */
export const WEAPON_SOURCES = ["finds", "robots"] as const;
export type WeaponSource = (typeof WEAPON_SOURCES)[number];

/** A class that carries the weapon, and in which slot. */
export interface WeaponPlace {
	cls: RobotClass;
	slot: WeaponSlot;
}

/** The robots of the missions in play that carry a weapon. */
export interface WeaponRobotCounts {
	/** Robots with stats of the mission's own on it. */
	custom: number;
	maps: number;
	missions: number;
	/** Robots, each once a mission. */
	robots: number;
}

/** A card of the list. */
export interface WeaponDexCard {
	/** TF2's number of the weapon. */
	id: number;
	name: string;
	/**
	 * A player can get it: from finds and chests, or from a robot that fights
	 * with it and can drop it.
	 */
	obtainable: boolean;
	/** In TF2's order of the classes. */
	places: WeaponPlace[];
	/** Null when no robot of a mission in play carries it. */
	robots: WeaponRobotCounts | null;
	slug: string;
	/** Every place it comes from. */
	sources: WeaponSource[];
	/** The tiers it can come in; none when it is not obtainable. */
	tiers: RandomWeaponTier[];
}

/** `GET /api/weapons`: every weapon by its number. */
export interface WeaponDexResponse {
	weapons: WeaponDexCard[];
}

/** A mission in play, for the pickers. */
export interface WeaponDexMission {
	id: string;
	/** The `id` of one of the maps. */
	map: string;
	name: string;
}

/** `GET /api/weapons/missions`. */
export interface WeaponDexMissionsResponse {
	maps: { id: string; title: string }[];
	missions: WeaponDexMission[];
}

/** Most robot names of one search. */
export const WEAPON_DEX_ROBOTS_MAX = 30;

/** `GET /api/weapons/robots?q=`: names of robots, the best match first. */
export interface WeaponDexRobotsResponse {
	names: string[];
}

/**
 * `GET /api/weapons/carried?map=&mission=&robot=`: the numbers of the weapons
 * that the robots which match all of them carry.
 */
export interface WeaponDexCarriedResponse {
	ids: number[];
}

/** The share of one tier, in percent of the weapons that drop. */
export interface WeaponTierChance {
	chancePct: number;
	tier: RandomWeaponTier;
}

/** A stat it can be rolled with. */
export interface WeaponRandomStat {
	good: boolean;
	key: string;
	/** One of these comes with an Exotic only. */
	special: boolean;
	/** "+5% to +20% damage bonus". */
	text: string;
}

/** What each tier of a weapon with random stats has. */
export interface WeaponRandomTier {
	goodStats: { max: number; min: number };
	/** The robots it can come with, one of them, each as likely. */
	robots: string[];
	tier: RandomWeaponTier;
}

/** Random stats of a weapon in the pool of finds and chests. */
export interface WeaponRandom {
	/** Chance that it also has one bad stat. */
	badChancePct: number;
	stats: WeaponRandomStat[];
	tiers: WeaponRandomTier[];
}

/** Random finds while playing. */
export interface WeaponFind {
	/** Chance that one roll gives this weapon. */
	chancePct: number;
	/** Active play for one roll, in seconds. */
	everySeconds: number;
	/** Weapons one player can find in a day. */
	perDay: number;
	tiers: WeaponTierChance[];
}

export interface WeaponChest {
	/** Chance that opening one gives this weapon. */
	chancePct: number;
	/** Its page in the Item Catalog. */
	href: string;
	name: string;
	picture: string | null;
	quality: string;
	tiers: WeaponTierChance[];
}

export const WEAPON_MVM_MODES = [
	"normal",
	"overclocked",
	"australium",
	"cursed",
] as const;
export type WeaponMvmMode = (typeof WEAPON_MVM_MODES)[number];

/** How often a robot drops the weapon it fights with, by kind of game. */
export interface WeaponMvmDrop {
	chancePct: number;
	giantChancePct: number;
	mode: WeaponMvmMode;
	tiers: WeaponTierChance[];
}

/** Copies of one item with this weapon that are for sale. */
export interface WeaponSale {
	/** Its item: /market/<itemId>. */
	itemId: string;
	listed: number;
	/** The lowest price, in credits. */
	lowest: number;
	name: string;
	rarity: string;
}

/** Most items of `forSale`, the cheapest first. */
export const WEAPON_DEX_SALES_MAX = 12;

/** `GET /api/weapons/:slug`. */
export interface WeaponDexPage extends WeaponDexCard {
	/** The general chests, worst to best; none when it is not in their pool. */
	chests: WeaponChest[];
	/** Null when it cannot be found while playing. */
	find: WeaponFind | null;
	forSale: WeaponSale[];
	/** Empty when no robot can drop it. */
	mvm: WeaponMvmDrop[];
	/** Null when it is not in the pool of finds and chests. */
	random: WeaponRandom | null;
	/** What TF2's weapon does by itself, in TF2's words. */
	stats: ItemStat[];
}

/**
 * How a robot has a weapon: it fights with it, has it beside the one it fights
 * with, or gets it later in the wave. A robot drops only what it fights with.
 */
export const WEAPON_USES = ["main", "beside", "later"] as const;
export type WeaponUse = (typeof WEAPON_USES)[number];

/** Why a robot never drops it. */
export const WEAPON_NO_DROPS = ["buster", "use", "weapon"] as const;
export type WeaponNoDrop = (typeof WEAPON_NO_DROPS)[number];

/** One robot of one mission that carries the weapon. */
export interface WeaponRobot {
	/** Chance that it drops it in a normal game; null when it never does. */
	chancePct: number | null;
	cls: RobotClass;
	giant: boolean;
	/** `name` is its page, null when it has none. */
	map: { id: string; name: string | null; title: string };
	mission: { id: string; name: string };
	/** The robot's name. */
	name: string;
	/** Null when it can drop. */
	noDrop: WeaponNoDrop | null;
	/** What the mission changed on it, in TF2's words. */
	stats: ItemStat[];
	/** The mission's own name for the weapon. */
	title: string | null;
	use: WeaponUse;
	/** "1-3, 5". */
	waves: string;
}

/** Robots on one page of the list. */
export const WEAPON_ROBOTS_PER_PAGE = 24;

/** `GET /api/weapons/:slug/robots?map=&mission=&robot=&drops=yes&page=`. */
export interface WeaponRobotsResponse {
	page: number;
	pages: number;
	robots: WeaponRobot[];
	total: number;
}

/** `GET /api/weapons/found`: the numbers of the weapons the viewer has had. */
export interface WeaponDexFoundResponse {
	ids: number[];
}

/** One of the viewer's own copies. */
export interface OwnWeapon {
	/** The copy: /inventory/me?inspect=<id>. */
	id: string;
	image: string | null;
	rarity: string;
	serial: number | null;
	tier: RandomWeaponTier | null;
	/** "Rapid Rocket Launcher of Embers". */
	title: string;
}

/** Most of their own copies a player is shown on the page of a weapon. */
export const WEAPON_DEX_MINE_MAX = 60;

/** `GET /api/weapons/:slug/mine`: the newest first. */
export interface WeaponDexMineResponse {
	total: number;
	weapons: OwnWeapon[];
}
