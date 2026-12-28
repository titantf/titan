// Every way to get a weapon with its chance (#4586), from what decides it: the
// pool and settings of the random weapons, the chests of the Item Catalog and
// the defaults of the titan-robotweapons plugin.
import { catalogHref } from "@hype/contracts/item-catalog";
import { itemImageUrl } from "@hype/contracts/items";
import {
	RANDOM_WEAPON_CHESTS,
	RANDOM_WEAPON_TIERS,
	type RandomWeaponSettings,
	type RandomWeaponTier,
	type RandomWeaponTierShares,
} from "@hype/contracts/random-weapons";
import { tf2StatRange } from "@hype/contracts/stats/item-stats";
import {
	WEAPON_MVM_MODES,
	type WeaponChest,
	type WeaponFind,
	type WeaponMvmDrop,
	type WeaponMvmMode,
	type WeaponRandom,
	type WeaponRandomStat,
	type WeaponTierChance,
} from "@hype/contracts/weapons/dex";
import { type mongoose, StoreItemModel } from "@hype/db";

import { cleanItemName } from "../commerce/items";
import { chestWeapons } from "../inventory/random-weapons/chest";
import { type PoolWeapon, WEAPON_POOL } from "../inventory/random-weapons/pool";
import { robotsFor } from "../inventory/random-weapons/robots";
import { rangeOf } from "../inventory/random-weapons/roll";
import { statsFor } from "../inventory/random-weapons/stats";
import titanConsole from "../servers/rcon/titan-console.generated.json";
import { cardWeapon } from "./weapons";

/** The lines of the pool by card: a weapon has one for each of its classes. */
const POOL = Map.groupBy(
	WEAPON_POOL,
	({ defindex }) => cardWeapon(defindex)?.id ?? defindex
);

export const poolLines = (card: number): readonly PoolWeapon[] =>
	POOL.get(card) ?? [];

/**
 * The chance that a random weapon is this one, from 0 to 1: every class is as
 * likely as the others, then its slots, then the weapons of the slot
 * (`rollBase` of random-weapons/roll).
 */
export function poolShareOf(lines: readonly PoolWeapon[]): number {
	const classes = new Set(WEAPON_POOL.map(({ classType }) => classType)).size;
	return lines.reduce((sum, { classType, slot }) => {
		const ofClass = WEAPON_POOL.filter((line) => line.classType === classType);
		const slots = new Set(ofClass.map((line) => line.slot)).size;
		const inSlot = ofClass.filter((line) => line.slot === slot).length;
		return sum + 1 / classes / slots / inSlot;
	}, 0);
}

const total = ({ base, exotic, mythic }: RandomWeaponTierShares) =>
	base + exotic + mythic;

const tierChances = (shares: RandomWeaponTierShares): WeaponTierChance[] =>
	RANDOM_WEAPON_TIERS.flatMap((tier) =>
		shares[tier] > 0
			? [{ chancePct: (shares[tier] / total(shares)) * 100, tier }]
			: []
	);

/** The tiers a weapon of the pool can have: a better one needs a robot for it. */
export const poolTiers = (lines: readonly PoolWeapon[]): RandomWeaponTier[] =>
	RANDOM_WEAPON_TIERS.filter(
		(tier) =>
			lines.length > 0 &&
			(tier === "base" ||
				lines.some((line) => robotsFor(line, tier).length > 0))
	);

export function findOf(
	lines: readonly PoolWeapon[],
	{ enabled, finds }: RandomWeaponSettings
): WeaponFind | null {
	if (!(enabled && finds.enabled && finds.perDay > 0 && lines.length > 0)) {
		return null;
	}
	return {
		chancePct: finds.chancePct * poolShareOf(lines),
		everySeconds: finds.blockSeconds,
		perDay: finds.perDay,
		tiers: tierChances(finds.tiers),
	};
}

interface ChestItem {
	_id: mongoose.Types.ObjectId;
	function?: string | null;
	image?: string | null;
	legacyId?: number | null;
	name: string;
	quality?: string | null;
}

const rankOf = (quality: string): number =>
	(RANDOM_WEAPON_CHESTS as readonly string[]).indexOf(quality);

/** Every chest that can hold a weapon of the pool, worst to best. */
export async function chestsOf(
	lines: readonly PoolWeapon[],
	settings: RandomWeaponSettings
): Promise<WeaponChest[]> {
	if (lines.length === 0) {
		return [];
	}
	const items = await StoreItemModel.find(
		// A rarer version of a chest is a collectible: it is never opened.
		{ function: "Chest", parentId: null, retiredAt: null },
		{ function: 1, image: 1, legacyId: 1, name: 1, quality: 1 }
	).lean<ChestItem[]>();
	const share = poolShareOf(lines);
	return items
		.flatMap((item) => {
			const weapons = chestWeapons(item, settings);
			const name = cleanItemName(item.name);
			return weapons
				? [
						{
							chancePct: weapons.chancePct * share,
							href: catalogHref({
								id: String(item._id),
								legacyId: item.legacyId,
								name,
							}),
							name,
							picture: item.image ? itemImageUrl(item.image) : null,
							quality: item.quality ?? "Common",
							tiers: tierChances(weapons.tiers),
						},
					]
				: [];
		})
		.sort(
			(a, b) =>
				rankOf(a.quality) - rankOf(b.quality) || a.name.localeCompare(b.name)
		);
}

/** The stats of one weapon with their ranges, each once. */
function rolledStats(
	lines: readonly PoolWeapon[],
	{ ranges }: RandomWeaponSettings
): WeaponRandomStat[] {
	const stats = new Map<string, WeaponRandomStat>();
	for (const line of lines) {
		for (const stat of statsFor(line)) {
			const { best, worst } = rangeOf(stat, line, ranges);
			const text = tf2StatRange(stat.id, worst, best)?.text;
			if (text) {
				const { good, key, special } = stat;
				stats.set(key, { good, key, special, text });
			}
		}
	}
	return [...stats.values()];
}

export function randomOf(
	lines: readonly PoolWeapon[],
	settings: RandomWeaponSettings
): WeaponRandom | null {
	return lines.length === 0
		? null
		: {
				badChancePct: settings.badChancePct,
				stats: rolledStats(lines, settings),
				tiers: poolTiers(lines).map((tier) => ({
					goodStats: settings.goodStats[tier],
					robots: [
						...new Set(
							lines.flatMap((line) =>
								robotsFor(line, tier).map(({ name }) => name)
							)
						),
					].sort((a, b) => a.localeCompare(b)),
					tier,
				})),
			};
}

const CONVARS = new Map(
	titanConsole.convars.map(({ default: value, name }) => [name, Number(value)])
);

/** A setting of the plugin as it is by default; the servers change none. */
function setting(mode: WeaponMvmMode, name: string): number {
	const key = mode === "normal" ? name : `${mode}_${name}`;
	const value = CONVARS.get(`titan_robotweapons_${key}`);
	if (value === undefined || Number.isNaN(value)) {
		throw new Error(`titan-robotweapons has no setting ${key}`);
	}
	return value;
}

const DROPS: readonly WeaponMvmDrop[] = WEAPON_MVM_MODES.map((mode) => ({
	chancePct: setting(mode, "chance") * 100,
	giantChancePct: setting(mode, "giant_chance") * 100,
	mode,
	tiers: tierChances({
		base: setting(mode, "tier_base"),
		exotic: setting(mode, "tier_exotic"),
		mythic: setting(mode, "tier_mythic"),
	}),
}));

/** How often a robot drops its weapon, by kind of game: a normal one first. */
export const mvmDrops = (): readonly WeaponMvmDrop[] => DROPS;
