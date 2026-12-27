// Weapons with random stats in chests (#1838): the chance a general chest
// gives one instead of an item of its pools, and what its odds page says about
// them. The opening (../chests.ts) and every page with odds ask here, so they
// cannot disagree. Themed chests have none.
import type { ChestRandomWeapon } from "@hype/contracts/chest-contents";
import {
	RANDOM_WEAPON_TIERS,
	type RandomWeaponChest,
	type RandomWeaponSettings,
	type RandomWeaponTierShares,
} from "@hype/contracts/random-weapons";
import { tf2StatRange } from "@hype/contracts/stats/item-stats";

import { WEAPON_POOL } from "./pool";
import { ROBOT_NAMES } from "./robots";
import { rangeOf } from "./roll";
import { ROLL_STATS, type RollStat } from "./stats";

interface Chest {
	function?: string | null;
	quality?: string | null;
}

/** The chance and tiers of a random weapon in `chest`; null when it has none. */
export function chestWeapons(
	chest: Chest,
	{ chests, enabled }: RandomWeaponSettings
): { chancePct: number; tiers: RandomWeaponTierShares } | null {
	const quality = chest.quality ?? "Common";
	const on = enabled && chests.enabled && chests.chancePct > 0;
	const plain =
		chest.function === "Chest" && Object.hasOwn(chests.tiers, quality);
	if (!(on && plain)) {
		return null;
	}
	return {
		chancePct: chests.chancePct,
		tiers: chests.tiers[quality as RandomWeaponChest],
	};
}

/**
 * What the pools of `chest` keep of their chance: the weapons take theirs from
 * all items alike, so the items keep their share between each other.
 */
export const poolShare = (
	chest: Chest,
	settings: RandomWeaponSettings
): number => 1 - (chestWeapons(chest, settings)?.chancePct ?? 0) / 100;

/** The widest range of a stat: some kinds of weapon have a smaller one. */
function widest(stat: RollStat, ranges: RandomWeaponSettings["ranges"]) {
	const all = stat.kinds.map((kind) => rangeOf(stat, { kind }, ranges));
	const up = all.some(({ best, worst }) => best > worst);
	const low = (values: number[]) => Math.min(...values);
	const high = (values: number[]) => Math.max(...values);
	const bests = all.map(({ best }) => best);
	const worsts = all.map(({ worst }) => worst);
	return up
		? { best: high(bests), worst: low(worsts) }
		: { best: low(bests), worst: high(worsts) };
}

/** What the odds page of `chest` tells about its random weapons. */
export function chestWeaponOdds(
	chest: Chest,
	settings: RandomWeaponSettings
): ChestRandomWeapon | null {
	const weapons = chestWeapons(chest, settings);
	if (!weapons) {
		return null;
	}
	const { tiers } = weapons;
	const total = tiers.base + tiers.exotic + tiers.mythic;
	return {
		badChancePct: settings.badChancePct,
		chancePct: weapons.chancePct,
		robots: [...ROBOT_NAMES],
		stats: ROLL_STATS.flatMap((stat) => {
			const { best, worst } = widest(stat, settings.ranges);
			const line = tf2StatRange(stat.id, worst, best);
			return line
				? [
						{
							good: stat.good,
							key: stat.key,
							special: stat.special,
							text: line.text,
						},
					]
				: [];
		}),
		tiers: RANDOM_WEAPON_TIERS.map((tier) => ({
			chancePct: (tiers[tier] / total) * 100,
			goodStats: settings.goodStats[tier],
			tier,
		})),
		weapons: new Set(WEAPON_POOL.map(({ defindex }) => defindex)).size,
	};
}
