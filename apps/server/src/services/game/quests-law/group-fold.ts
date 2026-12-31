// Adds the waiting points of a group contract to its shared counter
// (titantf/titan#196), in one short transaction outside the events: read the
// rows, `$inc` the run by their sum, delete exactly those rows. A row is either
// waiting or added, never both. The transaction that brings the run to its goal
// also marks it complete, so it completes once, whichever server or API replica
// folds it. Then its members are paid (./group-pay.ts).
//
// Folds of one run share one queue per process (one runs, one more waits). The
// `game-group-quests` job does what an interrupted fold left behind.
import { GameGroupQuestDeltaModel, GameGroupQuestRunModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logGameError } from "../core/log";
import { readRunKey, termsOf } from "./group-defs";
import { payRun } from "./group-pay";

/** Rows added per transaction (a backlog takes several). */
const FOLD_BATCH = 5000;

/** Adds up to FOLD_BATCH waiting rows of one run; returns how many. */
export async function foldRun(key: string, now = new Date()): Promise<number> {
	const { questId, scope } = readRunKey(key);
	return await withTransaction(async (session) => {
		const rows = await GameGroupQuestDeltaModel.find(
			{ runKey: key },
			{ delta: 1, endsAt: 1 }
		)
			.sort({ _id: 1 })
			.limit(FOLD_BATCH)
			.session(session)
			.lean();
		const [first] = rows;
		if (!first) {
			return 0;
		}
		const started = await GameGroupQuestRunModel.exists({ key }).session(
			session
		);
		const terms = started ? {} : await termsOf(questId, scope, session);
		if (terms) {
			const run = await GameGroupQuestRunModel.findOneAndUpdate(
				{ key },
				{
					$inc: { progress: rows.reduce((sum, row) => sum + row.delta, 0) },
					$setOnInsert: {
						...terms,
						completedAt: null,
						endsAt: first.endsAt,
						settledAt: null,
						status: "active",
					},
				},
				{
					projection: { goal: 1, progress: 1, status: 1 },
					returnDocument: "after",
					session,
					upsert: true,
				}
			).lean();
			if (run && run.status === "active" && run.progress >= run.goal) {
				await GameGroupQuestRunModel.updateOne(
					{ key, status: "active" },
					{ $set: { completedAt: now, status: "complete" } },
					{ session }
				);
			}
		}
		await GameGroupQuestDeltaModel.deleteMany(
			{ _id: { $in: rows.map((row) => row._id) } },
			{ session }
		);
		return rows.length;
	});
}

/** Returns how many members could not be paid. */
async function foldAndPay(key: string): Promise<number> {
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: folds of one run follow each other
		if ((await foldRun(key)) < FOLD_BATCH) {
			break;
		}
	}
	return await payRun(key);
}

interface FoldState {
	current: Promise<number> | null;
	queued: Promise<number> | null;
}
const folds = new Map<string, FoldState>();

function startFold(key: string, state: FoldState): Promise<number> {
	const run = foldAndPay(key).finally(() => {
		if (state.current === run) {
			state.current = null;
		}
		if (!(state.current || state.queued)) {
			folds.delete(key);
		}
	});
	state.current = run;
	return run;
}

/**
 * Resolves once a fold that started after this call is done, to how many members
 * could not be paid.
 */
export function requestFold(key: string): Promise<number> {
	const state = folds.get(key) ?? { current: null, queued: null };
	folds.set(key, state);
	if (!state.current) {
		return startFold(key, state);
	}
	state.queued ??= state.current
		.catch(() => undefined)
		.then(() => {
			state.queued = null;
			return startFold(key, state);
		});
	return state.queued;
}

/** Waits for the fold, but at most `ms`: the job is the backstop. */
export async function foldSoon(key: string, ms = 2000): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([
			requestFold(key).catch((error) =>
				logGameError("[game] group contract fold failed", error)
			),
			new Promise<void>((resolve) => {
				timer = setTimeout(resolve, ms);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

/** Most full runs one pass of the job looks at. */
const PAY_BATCH = 200;

/** The job: adds what still waits, then pays the runs that are not settled. */
export async function sweepGroupQuests(): Promise<{
	/** Members not paid, and contracts not looked at, because of an error. */
	failed: number;
	folded: number;
	unsettled: number;
}> {
	const waiting = await GameGroupQuestDeltaModel.distinct("runKey");
	const unsettled = await GameGroupQuestRunModel.find(
		{ settledAt: null, status: "complete" },
		{ key: 1 }
	)
		.sort({ completedAt: 1 })
		.limit(PAY_BATCH)
		.lean();
	const keys = new Set([...waiting, ...unsettled.map((run) => run.key)]);
	let failed = 0;
	for (const key of keys) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one run at a time
			failed += await requestFold(key);
		} catch (error) {
			failed += 1;
			logGameError("[game] group contract sweep failed", error);
		}
	}
	return { failed, folded: waiting.length, unsettled: unsettled.length };
}
