import type { MissionTimeMission } from "@hype/contracts/mission-times";

import { ScopeChip } from "./board-scope-bar";
import { missionTimesHref } from "./mission-times";

/**
 * Normal / x1000 above a mission's board, which are ranked apart. Only on a
 * mission somebody finished at x1000. Each choice is a link.
 */
export function MissionDifficulty({
	mission,
	x1000,
}: {
	mission: MissionTimeMission;
	x1000: boolean;
}) {
	if (mission.x1000BestSeconds === null) {
		return null;
	}
	return (
		<nav aria-label="Difficulty" className="mb-4 flex gap-2">
			<ScopeChip active={!x1000} href={missionTimesHref(mission.id, false)}>
				Normal
			</ScopeChip>
			<ScopeChip active={x1000} href={missionTimesHref(mission.id, true)}>
				x1000
			</ScopeChip>
		</nav>
	);
}
