// Community week progress outside the event transaction (docs/game/
// ARCHITECTURE.md §9). Every `counters.delta` with a `community:<weekId>` key
// used to `$inc` the ONE shared `CommunityChallengeWeek` document inside its
// snapshot transaction: with a fleet of servers every concurrent event
// transaction lost a WriteConflict and re-ran its whole handler (livelock).
//
// Now the event transaction only inserts a `GameCommunityDelta` row (inserts
// never conflict) next to the player's own contribution. After commit,
// `requestCommunityFold` moves the pending rows into the week document in one
// short transaction: read the rows, `$inc` the week by their sum, delete
// exactly those rows. Folds of one week are coalesced per process (one runs,
// at most one more is queued for everything that arrived meanwhile); two API
// replicas folding at once conflict only with each other, and the loser
// retries. Exactly-once: a row is either still pending or folded, never both
// (same transaction). The `game-community-fold` job folds what an
// interrupted after-commit step left behind.
import {
	CommunityChallengeWeekModel,
	GameCommunityDeltaModel,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { completeCommunityChallenge } from "../../challenges/community";
import { logGameError } from "../core/log";

type Id = mongoose.Types.ObjectId;

/** Rows folded per transaction (a backlog drains over several folds). */
export const FOLD_BATCH = 5000;

export interface FoldResult {
	completed: boolean;
	folded: number;
	points: number;
}

/** Fold up to FOLD_BATCH pending deltas of one week into its progress. */
export async function foldCommunityWeek(
	weekId: Id | string
): Promise<FoldResult> {
	const id = new mongoose.Types.ObjectId(String(weekId));
	const out = await withTransaction(async (session) => {
		const rows = await GameCommunityDeltaModel.find(
			{ weekId: id },
			{ delta: 1 }
		)
			.sort({ _id: 1 })
			.limit(FOLD_BATCH)
			.session(session)
			.lean();
		if (rows.length === 0) {
			return { after: null, folded: 0, points: 0 };
		}
		const points = rows.reduce((sum, r) => sum + r.delta, 0);
		const after = await CommunityChallengeWeekModel.findOneAndUpdate(
			{ _id: id },
			{ $inc: { progress: points } },
			{
				projection: { goal: 1, progress: 1, status: 1 },
				returnDocument: "after",
				session,
			}
		).lean();
		await GameCommunityDeltaModel.deleteMany(
			{ _id: { $in: rows.map((r) => r._id) } },
			{ session }
		);
		return { after, folded: rows.length, points };
	});
	let completed = false;
	if (
		out.after &&
		out.after.status === "active" &&
		out.after.progress >= out.after.goal
	) {
		// A failed completion never blocks folding; the challenges job retries it.
		try {
			({ completed } = await completeCommunityChallenge());
		} catch (error) {
			logGameError("[game] community completion after fold failed", error);
		}
	}
	return { completed, folded: out.folded, points: out.points };
}

/** Fold every pending row of one week (several transactions for a backlog). */
async function foldAll(weekId: string): Promise<void> {
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: folds of one week are sequential by design
		const res = await foldCommunityWeek(weekId);
		if (res.folded < FOLD_BATCH) {
			return;
		}
	}
}

interface FoldState {
	current: Promise<void> | null;
	queued: Promise<void> | null;
}
const folds = new Map<string, FoldState>();

function startFold(weekId: string, state: FoldState): Promise<void> {
	const run = foldAll(weekId).finally(() => {
		if (state.current === run) {
			state.current = null;
		}
		if (!(state.current || state.queued)) {
			folds.delete(weekId);
		}
	});
	state.current = run;
	return run;
}

/**
 * Fold the week's pending deltas after a commit. Resolves once a fold that
 * STARTED after this call finished (so the caller's own delta is included).
 * Concurrent callers share the queued fold: one running + one queued at most.
 */
export function requestCommunityFold(weekId: string): Promise<void> {
	let state = folds.get(weekId);
	if (!state) {
		state = { current: null, queued: null };
		folds.set(weekId, state);
	}
	const s = state;
	if (!s.current) {
		return startFold(weekId, s);
	}
	if (!s.queued) {
		const queued = s.current
			.catch(() => undefined)
			.then(() => {
				s.queued = null;
				return startFold(weekId, s);
			});
		s.queued = queued;
	}
	return s.queued;
}

/** Wait for `requestCommunityFold`, but at most `ms` (the job is the backstop). */
export async function foldSoon(weekId: string, ms = 2000): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([
			requestCommunityFold(weekId),
			new Promise<void>((resolve) => {
				timer = setTimeout(resolve, ms);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

/** Pending (not yet folded) points of one week. */
export async function pendingCommunityPoints(weekId: Id): Promise<number> {
	const [row] = await GameCommunityDeltaModel.aggregate<{ points: number }>([
		{ $match: { weekId } },
		{ $group: { _id: null, points: { $sum: "$delta" } } },
	]);
	return row?.points ?? 0;
}

/** Job backstop: fold every week that still has pending rows. */
export async function foldPendingCommunityWeeks(): Promise<{
	weeks: number;
}> {
	const weekIds = (await GameCommunityDeltaModel.distinct("weekId")) as Id[];
	for (const weekId of weekIds) {
		// biome-ignore lint/performance/noAwaitInLoops: one week at a time
		await requestCommunityFold(String(weekId));
	}
	return { weeks: weekIds.length };
}
