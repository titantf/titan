// Pure rules for missions in the Workshop (titantf/titan#1531): the list
// filters, the line on the card and what an edit may change.
import { mapName } from "@hype/contracts/map-names";
import {
	MISSION_TIER_LABELS,
	MISSION_TIERS,
	type MissionTier,
} from "@hype/contracts/staff-map-pools";
import {
	MISSION_LENGTHS,
	type MissionLength,
	type MissionRafmodFilter,
} from "@hype/contracts/workshop";
import type { StoredWorkshopMission } from "@hype/db";

import { normalizeTags } from "./common";

/** `waves` of the list query, shortest first. */
export const MISSION_LENGTH_KEYS = [
	"short",
	"medium",
	"long",
] as const satisfies readonly MissionLength[];

/** The mission filters of the list; only missions have what they ask for. */
export interface MissionListQuery {
	missionMaps?: string[];
	rafmod?: MissionRafmodFilter;
	tiers?: MissionTier[];
	waves?: MissionLength[];
}

const waveRange = (length: MissionLength) => {
	const { max, min } = MISSION_LENGTHS[length];
	return {
		"mission.waveCount":
			max === null ? { $gte: min } : { $gte: min, $lte: max },
	};
};

/** Conditions on the `mission` part of a submission, one per filter in use. */
export function missionFilters(
	query: MissionListQuery
): Record<string, unknown>[] {
	const and: Record<string, unknown>[] = [];
	if (query.missionMaps?.length) {
		and.push({ "mission.map": { $in: query.missionMaps } });
	}
	if (query.tiers?.length) {
		and.push({ "mission.tier": { $in: query.tiers } });
	}
	if (query.waves?.length) {
		and.push({ $or: query.waves.map(waveRange) });
	}
	if (query.rafmod) {
		and.push({ "mission.needsRafmod": query.rafmod === "yes" });
	}
	return and;
}

/**
 * The Mission Maker part of a submission. Null for every other type, and for
 * the missions of the old site, which have none.
 */
export const missionOf = (doc: {
	mission?: unknown;
	type?: string | null;
}): StoredWorkshopMission | null =>
	doc.type === "Mission" && doc.mission
		? (doc.mission as StoredWorkshopMission)
		: null;

const isTier = (tier: string): tier is MissionTier =>
	(MISSION_TIERS as readonly string[]).includes(tier);

export const tierLabel = (tier: string): string =>
	MISSION_TIER_LABELS[isTier(tier) ? tier : "other"];

/** The line on a mission's card: "mvm_decoy, 7 waves, Advanced". */
export const missionSubtitle = ({
	map,
	tier,
	waveCount,
}: Pick<StoredWorkshopMission, "map" | "tier" | "waveCount">): string =>
	`${mapName(map)}, ${waveCount} ${waveCount === 1 ? "wave" : "waves"}, ${tierLabel(tier)}`;

/**
 * The fields an edit of a mission, or of an accepted submission, writes: its
 * page. A mission's map, waves, difficulty and file only change when its maker
 * sends a new version from the Mission Maker; of an accepted one staff voted on
 * the rest.
 */
export const pageEdit = (input: {
	description: string;
	tags: readonly string[];
	thumbnail: string;
	title: string;
}) => ({
	description: input.description,
	tags: normalizeTags(input.tags),
	thumbnail: input.thumbnail,
	title: input.title.trim(),
});
