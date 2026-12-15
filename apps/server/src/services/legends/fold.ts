// A legend's pool outside the game event transaction, like the community week
// (services/game/challenges-contracts/community-fold.ts): game events only
// insert `LegendDelta` rows (inserts never conflict); after commit, the fold
// moves pending rows into the boss in one short transaction, in arrival order,
// keeping `damage` within 0..maxHealth. The row that takes the pool to zero is
// the final blow: the boss is beaten then, and later rows of it are dropped.
// Exactly-once: a row is either pending or folded (same transaction). Folds
// of one boss are coalesced per process; the `legends-fold` job is the
// backstop for an after-commit step that never ran.
import { LegendBossModel, LegendDeltaModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logGameError } from "../game/core/log";
import { payBossBanners } from "./rewards";

type Id = mongoose.Types.ObjectId;

/** Rows folded per transaction (a backlog drains over several folds). */
export const LEGEND_FOLD_BATCH = 5000;

export interface LegendFoldRow {
	_id: Id;
	delta: number;
	steamId: string | null;
	userId: Id | null;
}

export interface LegendFoldStart {
	beatenAt: Date | null;
	damage: number;
	maxHealth: number;
}

export interface LegendFoldOutcome {
	/** Set when this fold beat the boss: the row that did it. */
	beaten: { at: Date; row: LegendFoldRow } | null;
	damage: number;
}

/**
 * Apply rows in order to a boss (pure). A heal never lifts the pool above
 * full; damage never takes it below zero; nothing changes a beaten boss.
 */
export function applyLegendRows(
	start: LegendFoldStart,
	rows: readonly LegendFoldRow[]
): LegendFoldOutcome {
	let damage = Math.min(Math.max(0, start.damage), start.maxHealth);
	let beaten: LegendFoldOutcome["beaten"] = null;
	if (start.beatenAt) {
		return { beaten, damage };
	}
	for (const row of rows) {
		damage = Math.min(start.maxHealth, Math.max(0, damage + row.delta));
		if (damage >= start.maxHealth) {
			beaten = { at: row._id.getTimestamp(), row };
			break;
		}
	}
	return { beaten, damage };
}

/** The final blow of a beaten boss: the row's player, else the last player before it. */
function finalBlowOf(
	rows: readonly LegendFoldRow[],
	beaten: { row: LegendFoldRow }
): { steamId: string; userId: Id | null } | null {
	const upTo = rows.indexOf(beaten.row);
	for (let i = upTo; i >= 0; i -= 1) {
		const row = rows[i];
		if (row?.steamId) {
			return { steamId: row.steamId, userId: row.userId };
		}
	}
	return null;
}

export interface LegendFoldResult {
	beaten: boolean;
	folded: number;
}

/** Fold up to LEGEND_FOLD_BATCH pending rows of one boss. */
export async function foldLegend(
	bossId: Id | string
): Promise<LegendFoldResult> {
	const id = new mongoose.Types.ObjectId(String(bossId));
	const out = await withTransaction(async (session) => {
		const rows = await LegendDeltaModel.find(
			{ bossId: id },
			{ delta: 1, steamId: 1, userId: 1 }
		)
			.sort({ _id: 1 })
			.limit(LEGEND_FOLD_BATCH)
			.session(session)
			.lean<LegendFoldRow[]>();
		if (rows.length === 0) {
			return { beaten: false, folded: 0 };
		}
		const boss = await LegendBossModel.findById(id, {
			beatenAt: 1,
			damage: 1,
			maxHealth: 1,
		})
			.session(session)
			.lean<LegendFoldStart & { _id: Id }>();
		let beaten = false;
		if (boss) {
			const outcome = applyLegendRows(boss, rows);
			const set: Record<string, unknown> = { damage: outcome.damage };
			if (outcome.beaten) {
				beaten = true;
				set.beatenAt = outcome.beaten.at;
				set.finalBlow = finalBlowOf(rows, outcome.beaten);
			}
			await LegendBossModel.updateOne({ _id: id }, { $set: set }, { session });
		}
		await LegendDeltaModel.deleteMany(
			{ _id: { $in: rows.map((r) => r._id) } },
			{ session }
		);
		return { beaten, folded: rows.length };
	});
	if (out.beaten) {
		// A failed payout never blocks folding; the job pays what is left.
		try {
			await payBossBanners(id);
		} catch (error) {
			logGameError("[legends] banners after the final blow failed", error);
		}
	}
	return out;
}

/** Fold every pending row of one boss (several transactions for a backlog). */
async function foldAll(bossId: string): Promise<void> {
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: folds of one boss are sequential by design
		const res = await foldLegend(bossId);
		if (res.folded < LEGEND_FOLD_BATCH) {
			return;
		}
	}
}

interface FoldState {
	current: Promise<void> | null;
	queued: Promise<void> | null;
}
const folds = new Map<string, FoldState>();

function startFold(bossId: string, state: FoldState): Promise<void> {
	const run = foldAll(bossId).finally(() => {
		if (state.current === run) {
			state.current = null;
		}
		if (!(state.current || state.queued)) {
			folds.delete(bossId);
		}
	});
	state.current = run;
	return run;
}

/**
 * Fold the boss's pending rows after a commit. Resolves once a fold that
 * started after this call finished. One running and one queued at most.
 */
export function requestLegendFold(bossId: string): Promise<void> {
	let state = folds.get(bossId);
	if (!state) {
		state = { current: null, queued: null };
		folds.set(bossId, state);
	}
	const s = state;
	if (!s.current) {
		return startFold(bossId, s);
	}
	if (!s.queued) {
		s.queued = s.current
			.catch(() => undefined)
			.then(() => {
				s.queued = null;
				return startFold(bossId, s);
			});
	}
	return s.queued;
}

/** Wait for `requestLegendFold`, but at most `ms` (the job is the backstop). */
export async function legendFoldSoon(bossId: string, ms = 2000): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([
			requestLegendFold(bossId),
			new Promise<void>((resolve) => {
				timer = setTimeout(resolve, ms);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

/** Pending (not yet folded) pool change per boss. */
export async function pendingLegendDeltas(
	bossIds: readonly Id[]
): Promise<Map<string, number>> {
	if (bossIds.length === 0) {
		return new Map();
	}
	const rows = await LegendDeltaModel.aggregate<{ _id: Id; delta: number }>([
		{ $match: { bossId: { $in: [...bossIds] } } },
		{ $group: { _id: "$bossId", delta: { $sum: "$delta" } } },
	]);
	return new Map(rows.map((r) => [String(r._id), r.delta]));
}

/** Job backstop: fold every boss that still has pending rows. */
export async function foldPendingLegends(): Promise<{ bosses: number }> {
	const bossIds = (await LegendDeltaModel.distinct("bossId")) as Id[];
	for (const bossId of bossIds) {
		// biome-ignore lint/performance/noAwaitInLoops: one boss at a time
		await requestLegendFold(String(bossId));
	}
	return { bosses: bossIds.length };
}
