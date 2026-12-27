import { MISSION_TIER_LABELS, type MissionTier } from "./staff-map-pools";

/** The words a popfile's name says its difficulty with (titantf/titan#1151). */
export const MISSION_TIER_WORDS: ReadonlyMap<string, MissionTier> = new Map<
	string,
	MissionTier
>([
	["666", "666"],
	["adv", "advanced"],
	["exp", "expert"],
	["int", "intermediate"],
	["nor", "normal"],
]);

/** What the difficulty of a mission is read from. */
interface RatedMission {
	id: string;
	map: string;
	tier: MissionTier;
}

/**
 * The difficulty of a mission, for a page and for a filter alike; "other" when
 * nobody knows it. `tier` is "other" for a mission on none of our lists (Attack
 * on Teufort's own, a pulled one), and those have no map rewards. Its popfile
 * still says how hard it is, and the servers' menu reads it there too.
 */
export function shownTier({ id, map, tier }: RatedMission): MissionTier {
	if (tier !== "other") {
		return tier;
	}
	const own = id.startsWith(`${map}_`) ? id.slice(map.length + 1) : id;
	return MISSION_TIER_WORDS.get(own.split("_")[0] ?? "") ?? "other";
}

/** The difficulty a page writes next to a mission; null when nobody knows it. */
export function missionDifficulty(mission: RatedMission): string | null {
	const tier = shownTier(mission);
	return tier === "other" ? null : MISSION_TIER_LABELS[tier];
}
