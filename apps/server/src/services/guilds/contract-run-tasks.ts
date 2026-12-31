// What a picked guild contract asks of the member who looks at it (#1655):
// its tasks with their own progress. The run is the one they are on, else
// the newest one they finished that belongs to this pick (`openAtPick`);
// without a run, the contract's own tasks at 0. Only the viewer's own runs
// are read, and nothing here changes a bar (./contract-bars counts those).

import type { GuildContractRun } from "@hype/contracts/guild-contracts";
import { ContractRunModel } from "@hype/db";

import {
	type TaskRow,
	tasksByOwner,
} from "../game/challenges-contracts/contract-info";
import {
	hubTaskOf,
	type TaskRules,
	taskRules,
} from "../progression/hub/hub-tasks";
import {
	COUNTED_STATUSES,
	type PickContent,
	type WeekLean,
} from "./contract-bars";
import { openAtPick } from "./contract-run-rules";
import { type ObjectId, oid } from "./guards";

interface MyRun {
	_id: ObjectId;
	acceptedAt: Date;
	completedAt?: Date | null;
	contractId: ObjectId;
	score?: number;
	status: (typeof COUNTED_STATUSES)[number];
}

/**
 * The viewer's run to show per picked contract (contract id -> run), and how
 * often they took each this week (./guild-picks `guildTakes`, #4303).
 */
async function myRuns(
	week: WeekLean,
	viewerId: string
): Promise<{ runs: Map<string, MyRun>; taken: Map<string, number> }> {
	const pickedAt = new Map(
		week.picks.map((p) => [String(p.contractId), p.pickedAt.getTime()])
	);
	const since = new Date(Math.min(...pickedAt.values()));
	const runs = await ContractRunModel.find(
		{
			$or: [
				{ acceptedAt: { $gte: week.weekStart } },
				{ status: "active" },
				{ completedAt: { $gte: since } },
			],
			contractId: { $in: week.picks.map((p) => p.contractId) },
			status: { $in: [...COUNTED_STATUSES] },
			userId: oid(viewerId),
		},
		{ acceptedAt: 1, completedAt: 1, contractId: 1, score: 1, status: 1 }
	)
		.sort({ acceptedAt: -1 })
		.lean<MyRun[]>();
	const out = new Map<string, MyRun>();
	const taken = new Map<string, number>();
	for (const run of runs) {
		const id = String(run.contractId);
		if (run.acceptedAt >= week.weekStart) {
			taken.set(id, (taken.get(id) ?? 0) + 1);
		}
		if (!openAtPick(run, pickedAt.get(id) ?? Number.POSITIVE_INFINITY)) {
			continue;
		}
		// Newest first: only the run they are on comes before a newer one.
		if (!out.has(id) || run.status === "active") {
			out.set(id, run);
		}
	}
	return { runs: out, taken };
}

/** The contract's own tasks as a run shows them: at 0, or full once done. */
function templateTasks(
	rows: readonly TaskRow[],
	rules: TaskRules,
	done: boolean
): GuildContractRun["tasks"] {
	return rows.map((row) => {
		const task = hubTaskOf(row, rules);
		return { ...task, progress: done ? task.goal : 0 };
	});
}

/** The viewer's tasks and progress on each pick (`run`), by contract id. */
export async function viewerRuns(
	week: WeekLean,
	viewerId: string,
	content: Promise<PickContent>
): Promise<Map<string, GuildContractRun>> {
	const mineOf = async () => {
		const { runs, taken } = await myRuns(week, viewerId);
		const runIds = [...runs.values()].map((r) => r._id);
		const mine =
			runIds.length > 0
				? await tasksByOwner({ runId: { $in: runIds } })
				: new Map<string, TaskRow[]>();
		return { mine, runs, taken };
	};
	const [{ infos, tasks: templates }, { mine, runs, taken }] =
		await Promise.all([content, mineOf()]);
	const rules = await taskRules([
		...[...templates.values()].flat(),
		...[...mine.values()].flat(),
	]);
	return new Map(
		week.picks.map((pick): [string, GuildContractRun] => {
			const id = String(pick.contractId);
			const run = runs.get(id);
			const rows = run ? (mine.get(String(run._id)) ?? []) : [];
			return [
				id,
				{
					score: Math.max(0, Math.floor(run?.score ?? 0)),
					scoreGoal: infos.get(id)?.scoreGoal ?? 0,
					status: run?.status ?? null,
					taken: taken.get(id) ?? 0,
					tasks:
						rows.length > 0
							? rows.map((row) => hubTaskOf(row, rules))
							: templateTasks(
									templates.get(id) ?? [],
									rules,
									run !== undefined && run.status !== "active"
								),
				},
			];
		})
	);
}
