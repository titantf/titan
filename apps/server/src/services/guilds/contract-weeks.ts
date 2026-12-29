// Closing picked guild contract weeks: when a week ends its bars are frozen
// into `results` (the close job in jobs/pkg-guilds.ts, or the first read of
// last week's results), so last week's page never moves after that. The
// same transaction stores the guild's week score (week-scores.ts). It stays
// open for one minute after its end (GUILD_WEEK_GRACE_MS). A week
// that cannot be closed is logged and tried again by the next run; the other
// guilds go on without it.
//
// Rewards: guild contracts have no reward amounts in the code or config
// (`ContractReward` is only a type), so closing a week grants nothing and
// writes nothing to the XP or currency ledgers.

import type { GuildContractLastWeek } from "@hype/contracts/guild-contracts";
import { WEEK_MS, weekStart } from "@hype/contracts/guilds-week";
import { GuildContractWeekModel, GuildRivalModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { OwnerPageViewer } from "../../lib/owner-or-root";
import { logEvent } from "../../lib/request-log";
import {
	type Bar,
	barsFrom,
	iso,
	pointsOf,
	toDtos,
	type WeekLean,
	weekRow,
} from "./contract-bars";
import { shareGuildContracts } from "./contract-news";
import { logGuildEvent } from "./events";
import { loadGuildByTag, type ObjectId } from "./guards";
import { guildRivalResult, guildTrophies } from "./rivals";
import { requireReader } from "./root-access";
import { guildWeekResults, recordGuildWeekScore } from "./week-scores";

/**
 * How long an ended week stays open: game servers send the last points of the
 * week up to 15 seconds late, and a closed week never changes.
 */
export const GUILD_WEEK_GRACE_MS = 60_000;

/** Ended weeks closed per job run. */
const CLOSE_BATCH = 200;

/**
 * Freeze an ended week's bars once (guarded on `closedAt`). The call that
 * closes it also logs each picked contract that finished with a medal.
 */
async function closeWeek(week: WeekLean, nowMs: number): Promise<WeekLean> {
	const end = week.weekStart.getTime() + WEEK_MS;
	const raw = await pointsOf(week, end);
	const bars = barsFrom(week, raw);
	const results = week.picks.flatMap((p) => {
		const bar = bars.get(String(p.contractId));
		return bar ? [{ ...bar, contractId: p.contractId }] : [];
	});
	const closed = await withTransaction(async (session) => {
		const row = await GuildContractWeekModel.findOneAndUpdate(
			{ _id: week._id, closedAt: null },
			{ $set: { closedAt: new Date(nowMs), results } },
			{ returnDocument: "after", session }
		).lean<WeekLean>();
		if (!row) {
			return null;
		}
		// The week's score, from the same points that froze the bars.
		await recordGuildWeekScore(week, raw, session);
		for (const pick of week.picks) {
			const medal = bars.get(String(pick.contractId))?.medal;
			if (medal) {
				// biome-ignore lint/performance/noAwaitInLoops: a transaction runs one operation at a time
				await logGuildEvent(
					week.guildId,
					"contract_done",
					{ contract: pick.name, medal },
					session
				);
			}
		}
		await shareGuildContracts(week, bars, nowMs, session);
		return row;
	});
	// Someone else closed it first: theirs is the frozen one.
	return (
		closed ??
		(await GuildContractWeekModel.findById(week._id).lean<WeekLean>()) ??
		week
	);
}

/** `closeWeek` for a guild nobody waits for: a failure is logged, not thrown. */
async function closeQuietly(week: WeekLean, nowMs: number): Promise<boolean> {
	try {
		await closeWeek(week, nowMs);
		return true;
	} catch (error) {
		logEvent(
			"warn",
			{ action: "guilds.week_close_failed", guildId: String(week.guildId) },
			error
		);
		return false;
	}
}

/**
 * The close job: freeze every ended week not closed yet. `failed` counts the
 * weeks that could not be closed; they stay open for the next run.
 */
export async function closeEndedGuildContractWeeks(
	nowMs = Date.now(),
	signal?: AbortSignal
): Promise<{ closed: number; failed: number }> {
	const rows = await GuildContractWeekModel.find({
		closedAt: null,
		weekStart: {
			$lte: new Date(weekStart(nowMs - GUILD_WEEK_GRACE_MS) - WEEK_MS),
		},
	})
		.sort({ weekStart: 1, _id: 1 })
		.limit(CLOSE_BATCH)
		.lean<WeekLean[]>();
	let closed = 0;
	let failed = 0;
	for (const row of rows) {
		if (signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one week at a time keeps the database load flat and honours the abort signal
		if (await closeQuietly(row, nowMs)) {
			closed += 1;
		} else {
			failed += 1;
		}
	}
	return { closed, failed };
}

/**
 * Close the week of the guild's rival too, when the results are read before
 * the job ran: an open week has no stored score, so the rival would show 0
 * points and the reader's guild would look like the winner.
 */
async function closeRivalWeek(
	guildId: ObjectId,
	startMs: number,
	nowMs: number
): Promise<void> {
	const row = await GuildRivalModel.findOne(
		{ guildId, settledAt: null, weekStart: new Date(startMs) },
		{ rivalId: 1 }
	).lean<{ rivalId: ObjectId }>();
	const week = row ? await weekRow(row.rivalId, startMs) : null;
	if (week && !week.closedAt) {
		await closeQuietly(week, nowMs);
	}
}

/**
 * GET /:tag/contracts/last-week: last week's frozen bars, the guild's place,
 * score and best member (week-scores.ts), and its rivalry and the trophies
 * that week won (rivals.ts), members and root only. In the first minute of the new
 * week the bars are the running ones, and nothing is closed or decided yet.
 */
export async function guildContractLastWeek(
	tag: string,
	viewer: OwnerPageViewer,
	nowMs = Date.now()
): Promise<GuildContractLastWeek> {
	const guild = await loadGuildByTag(tag);
	await requireReader(guild, viewer);
	const start = weekStart(nowMs) - WEEK_MS;
	const end = start + WEEK_MS;
	const waiting = nowMs - end < GUILD_WEEK_GRACE_MS;
	let week = await weekRow(guild._id, start);
	if (!waiting) {
		if (week && !week.closedAt) {
			week = await closeWeek(week, nowMs);
		}
		await closeRivalWeek(guild._id, start, nowMs);
	}
	const bars =
		week && !week.closedAt
			? barsFrom(week, await pointsOf(week, end))
			: new Map<string, Bar>(
					(week?.results ?? []).map((r) => {
						const { contractId, ...bar } = r;
						return [String(contractId), bar];
					})
				);
	const [contracts, scores, rival, trophies] = await Promise.all([
		week ? toDtos(week, bars) : [],
		guildWeekResults(guild._id, start, viewer.id),
		waiting ? null : guildRivalResult(guild._id, start),
		guildTrophies(guild._id, start),
	]);
	return {
		contracts,
		rival,
		scores,
		trophies,
		weekEnd: iso(end),
		weekStart: iso(start),
	};
}
