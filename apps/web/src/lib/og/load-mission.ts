/**
 * The share card of a mission's records (#1443): its map's picture, its name
 * and its fastest time. Null when the API knows no such mission.
 */
import type { MissionTimesBoard } from "@hype/contracts/mission-times";

import { mapPictureUrl } from "@/components/servers/modes";
import { prettyMap } from "@/components/servers/rotation-model";
import { bestTimeOf } from "@/components/stats/mission-times";
import { loadMapCovers } from "@/lib/map-covers";

import type { DetailCardModel } from "./detail-card";
import { cardRead } from "./read";
import { formatCount } from "./text";

export async function loadMission(
	segment: string | undefined
): Promise<DetailCardModel | null> {
	let id: string;
	try {
		id = decodeURIComponent(segment ?? "");
	} catch {
		return null;
	}
	if (!id) {
		return null;
	}
	const board = await cardRead<MissionTimesBoard>(
		`/api/stats/leaderboards/missions/board?mission=${encodeURIComponent(id)}`
	);
	if (!board?.mission) {
		return null;
	}
	const { map, name, runs, waves } = board.mission;
	const covers = await loadMapCovers();
	const best = bestTimeOf(board.mission);
	const facts: { label: string; value: string }[] = [];
	if (best) {
		facts.push({ label: "Best time", value: best.time });
	}
	if (runs > 0) {
		facts.push({
			label: runs === 1 ? "Ranked run" : "Ranked runs",
			value: formatCount(runs),
		});
	}
	if (waves) {
		facts.push({
			label: waves === 1 ? "Wave" : "Waves",
			value: formatCount(waves),
		});
	}
	return {
		alt: `${best ? "The fastest teams on " : ""}${name}, a Mann vs. Machine mission on ${prettyMap(map)}, on Titan.`,
		art: { kind: "cover", src: mapPictureUrl(covers ?? new Map(), map, "mvm") },
		facts,
		kind: "MvM records",
		text: best?.mode
			? `${prettyMap(map)}. Best time with ${best.mode}.`
			: prettyMap(map),
		title: name,
	};
}
