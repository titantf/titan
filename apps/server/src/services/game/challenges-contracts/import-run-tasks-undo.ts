// Undo of the legacy open-runs backfill (./import-run-tasks.ts): closes the
// runs it opened again, as the migration left them.
//
//   cd apps/server && bun src/scripts/legacy-imports.ts contract-runs --target <url> --undo [--write]
import {
	ContractRunModel,
	ContractTaskModel,
	GameContractSlotModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { ObjectId } from "../core/types";
import { LEGACY_RUNS_SOURCE } from "./import-run-tasks";

export interface LegacyRunsUndoReport {
	/** opened runs closed again (tasks deleted, status and user cleared) */
	closed: number;
	/** nothing written: `closed` and `tasks` say what a real undo would do */
	dryRun: boolean;
	/** opened runs the player turned in, abandoned or let lapse since; kept */
	finished: number;
	/** per-run tasks deleted */
	tasks: number;
}

const OPEN_STATUSES = ["active", "complete"];

/**
 * Close again every run `importLegacyOpenRuns` opened that is still open:
 * delete its per-run tasks, clear its status, user and category (history
 * again, as the migration left it) and free the player's slot. A run the
 * player finished since stays as it is (`finished`). With `dryRun` it
 * counts only. A second undo finds nothing.
 */
export async function undoLegacyOpenRuns({
	dryRun = false,
}: {
	dryRun?: boolean;
} = {}): Promise<LegacyRunsUndoReport> {
	const report: LegacyRunsUndoReport = {
		closed: 0,
		dryRun,
		finished: await ContractRunModel.collection.countDocuments({
			importSource: LEGACY_RUNS_SOURCE,
			status: { $nin: OPEN_STATUSES },
		}),
		tasks: 0,
	};
	const runs = await ContractRunModel.collection
		.find<{ _id: ObjectId }>(
			{ importSource: LEGACY_RUNS_SOURCE, status: { $in: OPEN_STATUSES } },
			{ projection: { _id: 1 } }
		)
		.toArray();
	for (const { _id } of runs) {
		const step = dryRun ? countRunTasks : closeImportedRun;
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per run, in order
		const tasks = await step(_id);
		if (tasks === null) {
			report.finished += 1;
		} else {
			report.closed += 1;
			report.tasks += tasks;
		}
	}
	return report;
}

/** Per-run tasks an undo would delete (the dry undo). */
const countRunTasks = (runId: ObjectId): Promise<number> =>
	ContractTaskModel.countDocuments({ runId });

/** Close one opened run in one transaction (null: finished meanwhile). */
async function closeImportedRun(runId: ObjectId): Promise<number | null> {
	return await withTransaction(async (session) => {
		const run = await ContractRunModel.collection.findOneAndUpdate(
			{
				_id: runId,
				importSource: LEGACY_RUNS_SOURCE,
				status: { $in: OPEN_STATUSES },
			},
			{
				$unset: {
					category: "",
					importSource: "",
					status: "",
					userId: "",
				},
			},
			{ projection: { userId: 1 }, session }
		);
		if (!run) {
			return null;
		}
		const deleted = await ContractTaskModel.deleteMany({ runId }, { session });
		await GameContractSlotModel.updateOne(
			{ runId, userId: run.userId },
			{ $set: { runId: null } },
			{ session }
		);
		return deleted.deletedCount;
	});
}
