import { ScopeChip } from "./board-scope-bar";
import { MISSION_RUNS_PATH } from "./mission-runs";
import { MISSION_TIMES_PATH } from "./mission-times";

/** The two lists of /missions: the missions, and the finished runs. */
export function MissionPages({ shown }: { shown: "missions" | "runs" }) {
	return (
		<nav aria-label="MvM missions" className="mb-6 flex flex-wrap gap-1.5">
			<ScopeChip active={shown === "missions"} href={MISSION_TIMES_PATH}>
				Missions
			</ScopeChip>
			<ScopeChip active={shown === "runs"} href={MISSION_RUNS_PATH}>
				Runs
			</ScopeChip>
		</nav>
	);
}
