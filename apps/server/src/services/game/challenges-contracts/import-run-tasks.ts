// One-off, idempotent backfill of the legacy contract runs that were still
// open at cutover (after the contract templates of ./import.ts are in):
//
//   cd apps/server && bun src/scripts/legacy-imports.ts contract-runs --target <url> [--write] [--undo]
//
// Supersedes the archived branch
// wip/legacy-run-tasks-1209, which created per-run tasks for every legacy
// run but left the runs closed.
//
// Legacy kept one open run per player in `job_run` (status 0 = active,
// 1 = complete and waiting for the turn-in; titan/contract/function.sp
// loads `status < 2`) and the progress on each task of it in
// `job_run_task` (`job_uid` = the run, `task_id` = the task template,
// `points` = the progress). The migration imports `job_run` as a closed
// ContractRun (no user, no status; the legacy status in
// `legacyExtra.status`) and archives `job_run_task` in
// `legacy_job_run_task` with both keys resolved to the run and the template.
//
// This step opens the run each player held at cutover, the way
// `applyAccept` (./contracts.ts) opens a new one: the per-run task of every
// template of the contract (progress from `job_run_task`, capped at the
// goal), then the run's status, category and user, and the player's
// contract slot. The legacy accept time is kept, so the deadline is the
// legacy one. Not opened (left as history, nothing charged):
// - a run whose contract is disabled or gone (legacy hid those too),
// - an active run past its deadline and the overdue grace (legacy would
//   have marked it overdue the next time the player joined),
// - a run of a player hype has no profile for,
// - an older open run of the same player (legacy only showed one),
// - a run of a player who already holds a hype run,
// - a run of a contract without task templates.
// A run this step opened is skipped by every later run of it. With
// `dryRun` it makes every check and counts what it would open, writing
// nothing. Every run it opens is marked `importSource: LEGACY_RUNS_SOURCE`
// (raw field), so `undoLegacyOpenRuns` (./import-run-tasks-undo.ts) closes
// exactly those again.
//
// The accept time, completion time and player come from the run's own
// fields when the migration mapped the game plugin columns
// (packages/migrate rules-contracts.ts), else from `legacyExtra` (the
// shape of the 9 Dec 2026 import: `accepted`/`completed` unix seconds,
// `steamid` in any Steam id format).
import {
	ContractRunModel,
	ContractTaskModel,
	GameContractSlotModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";
import { withTransaction } from "@hype/db/lib/tx";

import type { ObjectId } from "../core/types";
import {
	type ContractInfo,
	contractInfos,
	openRun,
	runClock,
	type TaskRow,
	tasksByOwner,
} from "./contract-info";

/** Archive collection of the legacy `job_run_task` table (packages/migrate). */
export const LEGACY_RUN_TASKS = "legacy_job_run_task";

/** `importSource` of every run this step opened (raw field, undo key). */
export const LEGACY_RUNS_SOURCE = "legacy-open-runs";

/** Legacy `job_run.status` of a run the player still held. */
const LEGACY_ACTIVE = 0;
const LEGACY_COMPLETE = 1;

/** Legacy runs not opened yet that were open at cutover. */
export const LEGACY_OPEN_RUNS_FILTER = {
	"legacyExtra.status": {
		$in: [LEGACY_ACTIVE, LEGACY_COMPLETE, "0", "1"],
	},
	legacyId: { $exists: true },
	status: { $in: [null] },
};

export interface LegacyRunsImportReport {
	/** legacy runs open at cutover and not opened before */
	candidates: number;
	/** opened runs that were complete in legacy (waiting for the turn-in) */
	complete: number;
	/** nothing written: `opened`, `tasks` and the rest say what a real run
	 * would do now */
	dryRun: boolean;
	/** runs opened by this run of the step */
	opened: number;
	/** not opened, by reason */
	skipped: {
		/** contract disabled or not in hype */
		contract: number;
		/** active run past its deadline and the overdue grace */
		expired: number;
		/** the player holds a hype run already */
		hasOpenRun: number;
		/** no accept time or no player on the legacy row */
		incomplete: number;
		/** contract without task templates */
		noTasks: number;
		/** no hype profile for the player */
		noUser: number;
		/** an older open legacy run of the same player */
		older: number;
	};
	/** per-run tasks created */
	tasks: number;
	/** of those, with the legacy progress of a `job_run_task` row */
	tasksWithProgress: number;
	/** archive rows of an opened run whose task is not a template of its contract */
	unmatchedRows: number;
}

interface LegacyRun {
	_id: ObjectId;
	acceptedAt?: Date | null;
	completedAt?: Date | null;
	contractId: ObjectId;
	legacyExtra?: {
		accepted?: unknown;
		completed?: unknown;
		status?: unknown;
		steamid?: unknown;
	};
	legacyId?: unknown;
	steamId?: string | null;
}

/** A legacy time: a Date, or unix seconds (0 and junk: none). */
function legacyTime(value: unknown): Date | null {
	if (value instanceof Date) {
		return value.getTime() > 0 ? value : null;
	}
	if (typeof value !== "number" && typeof value !== "string") {
		return null;
	}
	const n = Number(value);
	return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : null;
}

/** A legacy Steam id in any format as SteamID64 (junk: none). */
const legacySteamId = (value: unknown): string | null =>
	typeof value === "string" || typeof value === "number"
		? tryToSteamId64(value)
		: null;

/** The run with the plugin columns read from `legacyExtra` when unmapped. */
const withLegacyColumns = (run: LegacyRun): LegacyRun => ({
	...run,
	acceptedAt: run.acceptedAt ?? legacyTime(run.legacyExtra?.accepted),
	completedAt: run.completedAt ?? legacyTime(run.legacyExtra?.completed),
	steamId: run.steamId ?? legacySteamId(run.legacyExtra?.steamid),
});

interface ArchiveRow {
	jobUid?: unknown;
	points?: unknown;
	taskId?: unknown;
}

interface Candidate {
	info: ContractInfo;
	progress: Map<string, number>;
	run: LegacyRun;
	status: "active" | "complete";
	templates: TaskRow[];
	userId: ObjectId;
}

const isObjectId = (value: unknown): value is ObjectId =>
	value instanceof mongoose.Types.ObjectId;

const pointsOf = (points: unknown): number => {
	const n = Math.floor(Number(points));
	return Number.isFinite(n) && n > 0 ? n : 0;
};

const newer = (a: LegacyRun, b: LegacyRun): boolean =>
	(a.acceptedAt?.getTime() ?? 0) - (b.acceptedAt?.getTime() ?? 0) > 0 ||
	(a.acceptedAt?.getTime() === b.acceptedAt?.getTime() &&
		Number(a.legacyId) > Number(b.legacyId));

/** The newest open legacy run of each player (the others: `older`). */
function newestPerPlayer(
	runs: LegacyRun[],
	report: LegacyRunsImportReport
): Map<string, LegacyRun> {
	const out = new Map<string, LegacyRun>();
	for (const run of runs) {
		if (!(run.acceptedAt && run.steamId)) {
			report.skipped.incomplete += 1;
			continue;
		}
		const held = out.get(run.steamId);
		if (!held) {
			out.set(run.steamId, run);
			continue;
		}
		report.skipped.older += 1;
		if (newer(run, held)) {
			out.set(run.steamId, run);
		}
	}
	return out;
}

/** Legacy progress by run and template (the first archive row counts). */
async function legacyProgress(
	runIds: ObjectId[]
): Promise<Map<string, Map<string, number>>> {
	const out = new Map<string, Map<string, number>>();
	const cursor = mongoose.connection
		.collection<ArchiveRow>(LEGACY_RUN_TASKS)
		.find(
			{ jobUid: { $in: runIds } },
			{ projection: { jobUid: 1, points: 1, taskId: 1 } }
		)
		.sort({ legacyId: 1 });
	for await (const row of cursor) {
		if (!(isObjectId(row.jobUid) && isObjectId(row.taskId))) {
			continue;
		}
		const byTemplate = out.get(String(row.jobUid)) ?? new Map();
		if (!byTemplate.has(String(row.taskId))) {
			byTemplate.set(String(row.taskId), pointsOf(row.points));
		}
		out.set(String(row.jobUid), byTemplate);
	}
	return out;
}

/** An active run past its deadline and the overdue grace. */
const expired = (run: LegacyRun, info: ContractInfo, now: Date): boolean => {
	const clock = runClock(run.acceptedAt as Date, info);
	return now.getTime() >= (clock.graceEndsAt ?? clock.deadline).getTime();
};

/** Runs to open, after every check that needs no transaction. */
async function pickRuns(
	runs: LegacyRun[],
	report: LegacyRunsImportReport,
	now: Date
): Promise<Candidate[]> {
	const newest = [...newestPerPlayer(runs, report).values()];
	const profiles = await ProfileModel.find(
		{ steamId: { $in: newest.map((r) => r.steamId as string) } },
		{ steamId: 1, userId: 1 }
	).lean();
	const userBySteam = new Map(profiles.map((p) => [p.steamId, p.userId]));
	const contractIds = [...new Set(newest.map((r) => String(r.contractId)))].map(
		(id) => new mongoose.Types.ObjectId(id)
	);
	const [infos, templatesByContract] = await Promise.all([
		contractInfos(contractIds, undefined, true),
		tasksByOwner({ contractId: { $in: contractIds }, runId: null }),
	]);
	const progress = await legacyProgress(newest.map((r) => r._id));
	const picks: Candidate[] = [];
	for (const run of newest) {
		const userId = userBySteam.get(run.steamId as string);
		const info = infos.get(String(run.contractId));
		const templates = templatesByContract.get(String(run.contractId)) ?? [];
		const status =
			Number(run.legacyExtra?.status) === LEGACY_COMPLETE
				? "complete"
				: "active";
		const skip = skipReason({ info, now, run, status, templates, userId });
		if (skip) {
			report.skipped[skip] += 1;
		} else if (info && userId) {
			const rows = progress.get(String(run._id)) ?? new Map();
			report.unmatchedRows += unmatched(rows, templates);
			picks.push({ info, progress: rows, run, status, templates, userId });
		}
	}
	return picks;
}

/** Why a run is not opened (none: open it). */
function skipReason(c: {
	info: ContractInfo | undefined;
	now: Date;
	run: LegacyRun;
	status: Candidate["status"];
	templates: TaskRow[];
	userId: ObjectId | null | undefined;
}): "contract" | "expired" | "noTasks" | "noUser" | null {
	if (!c.userId) {
		return "noUser";
	}
	if (!c.info) {
		return "contract";
	}
	if (c.templates.length === 0) {
		return "noTasks";
	}
	if (c.status === "active" && expired(c.run, c.info, c.now)) {
		return "expired";
	}
	return null;
}

/** Archive rows whose task is not a template of the run's contract. */
function unmatched(rows: Map<string, number>, templates: TaskRow[]): number {
	const ids = new Set(templates.map((t) => String(t._id)));
	return [...rows.keys()].filter((id) => !ids.has(id)).length;
}

type OpenOutcome =
	| { opened: true; tasks: number; withProgress: number }
	| { opened: false; reason: "changed" | "hasOpenRun" };

/** Per-run tasks of every template of the contract the run lacks. */
function runTasks(pick: Candidate, have: Set<string | undefined>) {
	return pick.templates
		.filter((t) => !have.has(String(t._id)))
		.map((t) => {
			const goal = Math.max(0, t.goal ?? 0);
			const points = pick.progress.get(String(t._id));
			return {
				doc: {
					contractId: pick.run.contractId,
					data: {
						...((t.data ?? {}) as Record<string, unknown>),
						templateId: String(t._id),
					},
					description: t.description ?? "",
					filter: t.filter,
					goal: t.goal ?? 0,
					lawModuleId: t.lawModuleId,
					progress: goal > 0 ? Math.min(goal, points ?? 0) : (points ?? 0),
					runId: pick.run._id,
				},
				withProgress: points !== undefined,
			};
		});
}

/** Open one run in one transaction, as `applyAccept` opens a new one. */
async function openLegacyRun(pick: Candidate): Promise<OpenOutcome> {
	const { info, run, status, userId } = pick;
	return await withTransaction(async (session): Promise<OpenOutcome> => {
		// the player's slot first: a concurrent accept of the player conflicts here
		await GameContractSlotModel.updateOne(
			{ userId },
			{ $set: { userId } },
			{ session, upsert: true }
		);
		const still = await ContractRunModel.exists({
			_id: run._id,
			status: { $in: [null] },
		}).session(session);
		if (!still) {
			return { opened: false, reason: "changed" };
		}
		if (await openRun(userId, session)) {
			return { opened: false, reason: "hasOpenRun" };
		}
		const existing = await ContractTaskModel.find(
			{ runId: run._id },
			{ "data.templateId": 1 },
			{ session }
		).lean<{ data?: { templateId?: string } }[]>();
		const tasks = runTasks(
			pick,
			new Set(existing.map((t) => t.data?.templateId))
		);
		if (tasks.length > 0) {
			await ContractTaskModel.insertMany(
				tasks.map((t) => t.doc),
				{ session }
			);
		}
		await ContractRunModel.updateOne(
			{ _id: run._id },
			{
				$set: {
					acceptedAt: run.acceptedAt,
					category: info.category,
					status,
					steamId: run.steamId,
					userId,
					...(status === "complete"
						? { completedAt: run.completedAt ?? run.acceptedAt }
						: {}),
				},
			},
			{ session }
		);
		// raw driver: the undo key is no schema path
		await ContractRunModel.collection.updateOne(
			{ _id: run._id },
			{ $set: { importSource: LEGACY_RUNS_SOURCE } },
			{ session }
		);
		await GameContractSlotModel.updateOne(
			{ userId },
			{ $set: { runId: run._id } },
			{ session }
		);
		return {
			opened: true,
			tasks: tasks.length,
			withProgress: tasks.filter((t) => t.withProgress).length,
		};
	});
}

/** What opening `pick` would do now, read only (the dry run). */
async function previewLegacyRun(pick: Candidate): Promise<OpenOutcome> {
	if (await openRun(pick.userId)) {
		return { opened: false, reason: "hasOpenRun" };
	}
	const existing = await ContractTaskModel.find(
		{ runId: pick.run._id },
		{ "data.templateId": 1 }
	).lean<{ data?: { templateId?: string } }[]>();
	const tasks = runTasks(
		pick,
		new Set(existing.map((t) => t.data?.templateId))
	);
	return {
		opened: true,
		tasks: tasks.length,
		withProgress: tasks.filter((t) => t.withProgress).length,
	};
}

export interface LegacyRunsImportOptions {
	/** check and count only, write nothing */
	dryRun?: boolean;
	/** the time deadlines are checked against */
	now?: Date;
}

/** Open the legacy runs that were open at cutover (see the file comment). */
export async function importLegacyOpenRuns({
	dryRun = false,
	now = new Date(),
}: LegacyRunsImportOptions = {}): Promise<LegacyRunsImportReport> {
	const report: LegacyRunsImportReport = {
		candidates: 0,
		complete: 0,
		dryRun,
		opened: 0,
		skipped: {
			contract: 0,
			expired: 0,
			hasOpenRun: 0,
			incomplete: 0,
			noTasks: 0,
			noUser: 0,
			older: 0,
		},
		tasks: 0,
		tasksWithProgress: 0,
		unmatchedRows: 0,
	};
	// raw driver: `legacyExtra` is not a schema path
	const runs = (
		await ContractRunModel.collection
			.find<LegacyRun>(LEGACY_OPEN_RUNS_FILTER, {
				projection: {
					acceptedAt: 1,
					completedAt: 1,
					contractId: 1,
					legacyExtra: 1,
					legacyId: 1,
					steamId: 1,
				},
			})
			.toArray()
	).map(withLegacyColumns);
	report.candidates = runs.length;
	for (const pick of await pickRuns(runs, report, now)) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per player, in order
		const outcome = await (dryRun ? previewLegacyRun : openLegacyRun)(pick);
		if (outcome.opened) {
			report.opened += 1;
			report.tasks += outcome.tasks;
			report.tasksWithProgress += outcome.withProgress;
			if (pick.status === "complete") {
				report.complete += 1;
			}
		} else if (outcome.reason === "hasOpenRun") {
			report.skipped.hasOpenRun += 1;
		}
	}
	return report;
}
