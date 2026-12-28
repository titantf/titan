// The cards of the Weapondex (#4586): every weapon of the pool of finds and
// chests and every weapon a robot of the missions in play carries, once each.
// Nothing is listed by hand: a weapon is here because one of the two has it.
import { ROBOT_CLASSES } from "@hype/contracts/mvm/robot-loadout";
import type { NamedWeapon } from "@hype/contracts/mvm/robot-weapon-rows";
import { RANDOM_WEAPON_TIERS } from "@hype/contracts/random-weapons";
import {
	type WeaponDexCard,
	type WeaponRobotCounts,
	weaponSlug,
} from "@hype/contracts/weapons/dex";

import { getRandomWeaponSettings } from "../inventory/random-weapons/settings";
import { cached, STALE_MS } from "../stats/cache";
import { poolLines, poolTiers } from "./chances";
import { type RobotIndex, robotIndex } from "./robots";
import { CARD_WEAPONS } from "./weapons";

const CARDS_MS = 60_000;

/** What the robots have of a weapon, and whether one of them drops it. */
function robotsWith(
	card: number,
	{ byCard, missions }: RobotIndex
): { counts: WeaponRobotCounts | null; drops: boolean } {
	const rows = byCard.get(card) ?? [];
	/** A robot with two versions of the weapon is one robot. */
	const robots = (from: typeof rows) =>
		new Set(from.map(({ line, mission }) => `${mission}\n${line}`)).size;
	const played = new Set(rows.map(({ mission }) => mission));
	return {
		counts:
			rows.length === 0
				? null
				: {
						custom: robots(rows.filter(({ custom }) => custom)),
						maps: new Set([...played].map((id) => missions.get(id)?.map)).size,
						missions: played.size,
						robots: robots(rows),
					},
		drops: rows.some(({ noDrop }) => noDrop === null),
	};
}

function cardOf(
	{ id, name, slots }: NamedWeapon,
	index: RobotIndex,
	finds: boolean
): WeaponDexCard[] {
	const pool = poolLines(id);
	const { counts, drops } = robotsWith(id, index);
	if (pool.length === 0 && !counts) {
		return [];
	}
	const found = finds ? poolTiers(pool) : [];
	const tiers = drops ? [...RANDOM_WEAPON_TIERS] : found;
	return [
		{
			id,
			name,
			obtainable: tiers.length > 0,
			places: ROBOT_CLASSES.flatMap((cls) => {
				const slot = slots[cls];
				return slot ? [{ cls, slot }] : [];
			}),
			robots: counts,
			slug: weaponSlug(name),
			sources: [
				...(pool.length > 0 ? (["finds"] as const) : []),
				...(counts ? (["robots"] as const) : []),
			],
			tiers,
		},
	];
}

async function readCards(): Promise<WeaponDexCard[]> {
	const [index, { chests, enabled, finds }] = await Promise.all([
		robotIndex(),
		getRandomWeaponSettings(),
	]);
	const canFind = enabled && (finds.enabled || chests.enabled);
	const cards = CARD_WEAPONS.flatMap((row) => cardOf(row, index, canFind));
	return cards.sort((a, b) => a.id - b.id);
}

/** Every card, by TF2's number of the weapon. */
export const weaponDexCards = (): Promise<WeaponDexCard[]> =>
	cached("weapondex:cards", CARDS_MS, readCards, STALE_MS);
