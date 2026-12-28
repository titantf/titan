// The contracts a player holds, for the phone app (GET /contracts/mine): the
// runs still open, with the clock, the score and the task words of the hub, so
// the app and the /contracts page never disagree. Claimed, dropped, expired
// and overdue runs are over and are left out.
import type { MyContract } from "@hype/contracts/progression";
import { mongoose } from "@hype/db";

import { moduleCodes } from "../game/challenges-contracts/caps";
import {
	contractInfos,
	openRuns,
	runClock,
	tasksByOwner,
} from "../game/challenges-contracts/contract-info";
import { taskWords } from "../game/challenges-contracts/task-objective";

const whole = (value: number | null | undefined) =>
	Math.max(0, Math.floor(value ?? 0));

export async function myContracts(userId: string): Promise<MyContract[]> {
	const runs = await openRuns(new mongoose.Types.ObjectId(userId));
	const [infos, tasks] = await Promise.all([
		contractInfos(runs.map((r) => r.contractId)),
		tasksByOwner({ runId: { $in: runs.map((r) => r._id) } }),
	]);
	const modules = await moduleCodes(
		[...tasks.values()].flat().map((t) => t.lawModuleId)
	);
	const items = await Promise.all(
		runs.map(async (run): Promise<MyContract[]> => {
			const info = infos.get(String(run.contractId));
			if (!(info && run.acceptedAt)) {
				return [];
			}
			const rows = tasks.get(String(run._id)) ?? [];
			const words = await taskWords(
				rows,
				modules,
				info.scoreGoal > 0 ? "score" : "tasks"
			);
			const clock = runClock(run.acceptedAt, info);
			const complete = run.status === "complete";
			return [
				{
					acceptedAt: run.acceptedAt.toISOString(),
					completed: complete,
					contract: {
						description: info.description,
						id: String(info.id),
						name: info.name || "Contract",
					},
					deadline: clock.deadline.toISOString(),
					// A finished run is never late.
					graceEndsAt: complete
						? null
						: (clock.graceEndsAt?.toISOString() ?? null),
					id: String(run._id),
					score: whole(run.score),
					scoreGoal: info.scoreGoal,
					status: complete ? "complete" : "active",
					tasks: rows.map((t, i) => ({
						description: words[i]?.objective ?? "",
						goal: whole(t.goal),
						id: String(t._id),
						notes: words[i]?.notes ?? [],
						progress: whole(t.progress),
					})),
				},
			];
		})
	);
	return items.flat();
}
