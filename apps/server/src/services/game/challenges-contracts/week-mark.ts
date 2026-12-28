// What a contract run was worth when the week turned (#4069). A guild week that
// is closed late reads it, so work of the new week does not count for the old.
import { fractionDone } from "@hype/contracts/contract-time";
import { runPoints } from "@hype/contracts/guild-picks-rules";
import { weekStart } from "@hype/contracts/guilds-week";

import type { ContractInfo, HeldRun, TaskRow } from "./contract-info";

/**
 * The mark to store with the first progress of a new week, from the run and
 * its tasks as they were before it; nothing when the week is the same.
 */
export function weekMarkAt(
	run: HeldRun["run"],
	{ scoreGoal }: Pick<ContractInfo, "scoreGoal">,
	tasks: TaskRow[],
	at: Date
): { weekMark?: { points: number; weekStart: Date } } {
	const start = weekStart(at.getTime());
	const last = (run.lastProgressAt ?? run.acceptedAt).getTime();
	if (last >= start) {
		return {};
	}
	const fraction = fractionDone({
		mode: scoreGoal > 0 ? "score" : "tasks",
		score: run.score ?? 0,
		scoreGoal,
		tasks,
	});
	return {
		weekMark: {
			points: runPoints(fraction, run.status === "complete"),
			weekStart: new Date(start),
		},
	};
}
