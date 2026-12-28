import type { Route } from "next";

import { mvmBookHref } from "@/config/collection-views";

import { ScopeChip } from "./board-scope-bar";
import { MISSION_RUNS_PATH } from "./mission-runs";
import { MISSION_TIMES_PATH } from "./mission-times";

/** The ways into the MvM records: by mission, by finished run, or your own book. */
export function MissionPages({ shown }: { shown: "missions" | "runs" }) {
	return (
		<nav aria-label="MvM records" className="mb-6 flex flex-wrap gap-1.5">
			<ScopeChip active={shown === "missions"} href={MISSION_TIMES_PATH}>
				Missions
			</ScopeChip>
			<ScopeChip active={shown === "runs"} href={MISSION_RUNS_PATH}>
				Find a run
			</ScopeChip>
			<ScopeChip active={false} href={mvmBookHref() as Route}>
				MvM Book
			</ScopeChip>
		</nav>
	);
}
