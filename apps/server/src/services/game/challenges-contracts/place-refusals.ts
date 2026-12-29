// Every refusal of a counter batch by where it was earned, in one call: a rule
// for real players sent from a robot place (./players-only.ts, #1607), then
// progress of a player who is not in the round (./round-side.ts, #1747).
import type { mongoose } from "@hype/db";

import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
} from "../core/registry";
import { taskLaw } from "./bot-tasks";
import { refuseRobotPlace } from "./players-only";
import { type EntryLaw, refuseOutsideRound } from "./round-side";

interface Split {
	allowed: CounterEntryInput[];
	refused: string[];
}

/** The entries that may count where they were earned, and the keys that may not. */
export async function refuseByPlace(
	ctx: EventCtx,
	section: "cards" | "challenges" | "contracts" | "quests",
	entries: CounterEntryInput[],
	window: CounterWindow,
	lawOf: (entry: CounterEntryInput) => EntryLaw | undefined
): Promise<Split> {
	const robots = await refuseRobotPlace(
		ctx,
		section,
		entries,
		(entry) => lawOf(entry)?.filter
	);
	const round = await refuseOutsideRound(
		ctx,
		section,
		robots.allowed,
		window,
		lawOf
	);
	return {
		allowed: round.allowed,
		refused: [...robots.refused, ...round.refused],
	};
}

/**
 * The `contract:<runId>:<taskId>` counters of one run that may count, by
 * `refuseByPlace`. Play counts on an idle server too (see core/idle-server.ts).
 */
export async function refuseTasks(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	tasks: readonly (Parameters<typeof taskLaw>[0] & {
		_id: mongoose.Types.ObjectId;
		lawModuleId?: mongoose.Types.ObjectId | null;
	})[],
	modules: ReadonlyMap<string, string>,
	window: CounterWindow
): Promise<Split> {
	const byId = new Map(tasks.map((task) => [String(task._id), task]));
	const lawOf = ({ parts }: CounterEntryInput) => {
		const task = byId.get(parts[1] ?? "");
		const module = modules.get(String(task?.lawModuleId)) ?? "";
		return task && { module, task };
	};
	const may = await refuseByPlace(
		ctx,
		"contracts",
		entries,
		window,
		(entry) => {
			const law = lawOf(entry);
			return (
				law && {
					code: law.module,
					filter: taskLaw(law.task, law.module).filter,
				}
			);
		}
	);
	return may;
}
