// A legend's pool outside the game event transaction, like the community week
// (services/game/challenges-contracts/community-fold.ts): game events only
// insert `LegendDelta` rows (inserts never conflict); after commit, the fold
// moves pending rows into the boss in one short transaction, in arrival order,
// keeping `damage` within 0..maxHealth. The row that takes the pool to zero is
// the final blow: the boss is beaten then, and later rows of it are dropped.
// Exactly-once: a row is either pending or folded (same transaction). Folds
// of one boss are coalesced per process; the `legends-fold` job is the
// backstop for an after-commit step that never ran.
//
// The deltas it applies go into the contribution ledger (#870, ./ledger.ts)
// in the same transaction, before they are deleted.
//
// The fold also moves the boss into its next phase (never back) when the bar
// crosses a line (@hype/contracts/legends-fight), and posts the news of a new
// phase and of the final blow after commit.
//
// While a legend's healer escort lives (#1002, ./heal-tick.ts), its share of
// the damage folded hits the escort first; the fold that kills it adds the
// kill bonus as a pending delta (the read counts it at once, the next fold
// applies it) and the heal it stopped to the ledger (./heal-prevented.ts).
import {
	deeperLegendPhase,
	type LegendFall,
	type LegendPhase,
	legendEscortSplit,
	legendHealConfig,
	legendHealNumber,
	legendPhaseAt,
	legendPhaseOf,
} from "@hype/contracts/legends-hunt";
import { LegendBossModel, LegendDeltaModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import { logGameError } from "../game/core/log";
import { startLegendBadges } from "./badges";
import { escortPrevented, writeHealPrevented } from "./heal-prevented";
import {
	type LegendLedgerDelta,
	legendRowsApplied,
	writeLegendLedger,
} from "./ledger";
import {
	announceFinalBlow,
	announcePhase,
	legendTitle,
	postLegendNews,
} from "./news";
import { payBossBanners } from "./rewards";

type Id = mongoose.Types.ObjectId;

/** Rows folded per transaction (a backlog drains over several folds). */
export const LEGEND_FOLD_BATCH = 5000;

export type LegendFoldRow = LegendLedgerDelta;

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

/**
 * The healer escort's part of a fold (pure): its share of the damage in the
 * rows, never more than the health it has left.
 */
export function legendEscortFold(
	escortHp: number,
	share: number,
	rows: readonly Pick<LegendFoldRow, "delta">[]
): { hpLeft: number; taken: number } {
	const dealt = rows.reduce((sum, row) => sum + Math.max(0, row.delta), 0);
	const { escort } = legendEscortSplit(dealt, escortHp, share);
	return { hpLeft: escortHp - escort, taken: escort };
}

interface EscortNews {
	bonus: number;
	boss: { _id: Id; name: string; slot: number };
	name: string;
}

export interface LegendFoldResult {
	beaten: boolean;
	folded: number;
}

interface FoldNews {
	boss: { _id: Id; name: string; slot: number };
	finalBlow: string | null;
	phase: LegendPhase | null;
}

interface EscortBoss {
	_id: Id;
	beatenAt: Date | null;
	escortHp?: number | null;
	hunt: Id;
	maxHealth: number;
	name: string;
	slot: number;
}

/**
 * The healer escort takes its share of this fold's damage first (#1002); at
 * zero it dies and the legend takes a bonus hit. Writes escortHp (and
 * escortDeadAt) into `set`; returns the legend's damage after the share.
 */
async function foldEscortShare(
	boss: EscortBoss,
	rows: readonly LegendFoldRow[],
	damage: number,
	set: Record<string, unknown>,
	session: mongoose.ClientSession
): Promise<{ damage: number; escortNews: EscortNews | null }> {
	const { escort } = legendHealConfig(boss.slot);
	const escortHp = boss.escortHp ?? 0;
	if (!escort || escortHp <= 0 || boss.beatenAt) {
		return { damage, escortNews: null };
	}
	const fold = legendEscortFold(escortHp, escort.damageShare, rows);
	const left = Math.max(0, damage - fold.taken);
	set.escortHp = fold.hpLeft;
	if (fold.hpLeft > 0) {
		return { damage: left, escortNews: null };
	}
	const bonus = Math.round(boss.maxHealth * escort.killBonus);
	const now = new Date();
	set.escortDeadAt = now;
	const legends = await LegendBossModel.find(
		{ hunt: boss.hunt },
		{ beatenAt: 1, slot: 1 }
	)
		.session(session)
		.lean<LegendFall[]>();
	// What it would still have healed (#1002): a healPrevented ledger row.
	await writeHealPrevented(
		boss._id,
		{
			amount: escortPrevented(boss, now, legends),
			at: now,
			code: "escort_kill",
			key: `${String(boss._id)}:escort:prevented`,
		},
		session
	);
	await LegendDeltaModel.create(
		[
			{
				at: now,
				bossId: boss._id,
				code: "escort_kill",
				delta: bonus,
				kind: "order",
				steamId: null,
				units: 1,
				userId: null,
			},
		],
		{ session }
	);
	return { damage: left, escortNews: { bonus, boss, name: escort.name } };
}

/** Fold up to LEGEND_FOLD_BATCH pending rows of one boss. */
export async function foldLegend(
	bossId: Id | string
): Promise<LegendFoldResult> {
	const id = new mongoose.Types.ObjectId(String(bossId));
	const out = await withTransaction(async (session) => {
		const rows = await LegendDeltaModel.find({ bossId: id })
			.sort({ _id: 1 })
			.limit(LEGEND_FOLD_BATCH)
			.session(session)
			.lean<LegendFoldRow[]>();
		if (rows.length === 0) {
			return { beaten: false, escortNews: null, folded: 0, news: null };
		}
		const boss = await LegendBossModel.findById(id, {
			beatenAt: 1,
			damage: 1,
			escortHp: 1,
			hunt: 1,
			maxHealth: 1,
			name: 1,
			phase: 1,
			slot: 1,
		})
			.session(session)
			.lean<
				LegendFoldStart & {
					_id: Id;
					escortHp?: number | null;
					hunt: Id;
					name: string;
					phase?: string;
					slot: number;
				}
			>();
		let beaten = false;
		let news: FoldNews | null = null;
		let escortNews: EscortNews | null = null;
		if (boss) {
			const outcome = applyLegendRows(boss, rows);
			const applied = legendRowsApplied(
				boss,
				rows,
				outcome.beaten?.row ?? null
			);
			await writeLegendLedger(id, applied, session);
			let { damage } = outcome;
			const set: Record<string, unknown> = {};
			if (!outcome.beaten) {
				({ damage, escortNews } = await foldEscortShare(
					boss,
					rows,
					damage,
					set,
					session
				));
			}
			set.damage = damage;
			const was = legendPhaseOf(boss.phase);
			const phase = deeperLegendPhase(
				was,
				legendPhaseAt(boss.maxHealth - damage, boss.maxHealth)
			);
			const lite = { _id: boss._id, name: boss.name, slot: boss.slot };
			if (phase !== was && !boss.beatenAt) {
				set.phase = phase;
				news = { boss: lite, finalBlow: null, phase };
			}
			if (outcome.beaten) {
				beaten = true;
				set.beatenAt = outcome.beaten.at;
				const blow = finalBlowOf(rows, outcome.beaten);
				set.finalBlow = blow;
				news = { boss: lite, finalBlow: blow?.steamId ?? "", phase: null };
			}
			await LegendBossModel.updateOne({ _id: id }, { $set: set }, { session });
		}
		await LegendDeltaModel.deleteMany(
			{ _id: { $in: rows.map((r) => r._id) } },
			{ session }
		);
		return { beaten, escortNews, folded: rows.length, news };
	});
	if (out.beaten) {
		// A failed payout never blocks folding; the job pays what is left.
		try {
			await payBossBanners(id);
		} catch (error) {
			logGameError("[legends] banners after the final blow failed", error);
		}
		// Everyone who helped gets the legend's badge (#870); never blocks.
		startLegendBadges(id);
	}
	const { escortNews, news } = out;
	if (escortNews) {
		try {
			const title = legendTitle(escortNews.boss);
			await postLegendNews({
				key: `${String(id)}:escort:killed`,
				site: true,
				text: `${escortNews.name} is down! ${title} takes ${legendHealNumber(escortNews.bonus)} bonus damage and loses its healer escort.`,
				title: `${escortNews.name} killed`,
			});
		} catch (error) {
			logGameError("[legends] escort news failed", error);
		}
	}
	if (news) {
		// News never blocks folding either (a line is made once by its key).
		try {
			if (news.finalBlow !== null) {
				await announceFinalBlow(news.boss, news.finalBlow || null);
			} else if (news.phase) {
				await announcePhase(news.boss, news.phase);
			}
		} catch (error) {
			logGameError("[legends] news after a fold failed", error);
		}
	}
	return { beaten: out.beaten, folded: out.folded };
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

/**
 * Fold soon, without making the caller wait: a game server's next event of the
 * same player waited here, up to 2 s per event (titan#1459). Page reads add the
 * pending rows themselves, and the job is the backstop.
 */
export function foldLegendLater(bossId: string): void {
	requestLegendFold(bossId).catch((error: unknown) => {
		logGameError("[legends] fold after an event failed", error);
	});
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

/**
 * Job backstop: fold every boss that still has pending rows. One that fails
 * does not keep back the others (#6527).
 */
export async function foldPendingLegends(): Promise<{ bosses: number }> {
	const bossIds = (await LegendDeltaModel.distinct("bossId")) as Id[];
	const failures = new Failures();
	for (const bossId of bossIds) {
		// biome-ignore lint/performance/noAwaitInLoops: one boss at a time
		await failures.run(
			{ action: "legends.fold_failed", bossId: String(bossId) },
			() => requestLegendFold(String(bossId))
		);
	}
	failures.throwIfAny("legends could not add up their damage");
	return { bosses: bossIds.length };
}
