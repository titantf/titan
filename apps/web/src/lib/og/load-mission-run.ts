/** Reads one finished MvM run (#1893) for its share card. Null when there is no such run. */
import type { MissionRunDetail } from "@hype/contracts/mission-runs";

import { mapPictureUrl } from "@/components/servers/modes";
import { loadMapCovers } from "@/lib/map-covers";

import type { DetailCardModel } from "./detail-card";
import { missionRunCard } from "./mission-run-model";
import { cardRead } from "./read";

const RUN_ID = /^[a-f\d]{24}$/i;

export async function loadMissionRun(
	id: string | undefined
): Promise<DetailCardModel | null> {
	if (!(id && RUN_ID.test(id))) {
		return null;
	}
	const run = await cardRead<MissionRunDetail>(
		`/api/stats/leaderboards/missions/runs/${id}`
	);
	if (!run?.mission) {
		return null;
	}
	const covers = await loadMapCovers();
	return missionRunCard(
		run,
		mapPictureUrl(covers ?? new Map(), run.mission.map, "mvm")
	);
}
