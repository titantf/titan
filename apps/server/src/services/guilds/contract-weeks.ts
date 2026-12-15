// Closing picked guild contract weeks: when a week ends its bars are frozen
// into `results` (the close job in jobs/pkg-guilds.ts, or the first read of
// last week's results), so last week's page never moves after that.
//
// Rewards: guild contracts have no reward amounts in the code or config
// (`ContractReward` is only a type), so closing a week grants nothing and
// writes nothing to the XP or currency ledgers.

import type { GuildContractLastWeek } from "@hype/contracts/guild-contracts";
import { WEEK_MS, weekStart } from "@hype/contracts/guilds-week";
import { GuildContractWeekModel } from "@hype/db";

import {
	type Bar,
	barsOf,
	iso,
	toDtos,
	type WeekLean,
	weekRow,
} from "./contract-bars";
import { loadGuildByTag, requireMember } from "./guards";

/** Ended weeks closed per job run. */
const CLOSE_BATCH = 200;

/** Freeze an ended week's bars once (guarded on `closedAt`). */
async function closeWeek(week: WeekLean, nowMs: number): Promise<WeekLean> {
	const end = week.weekStart.getTime() + WEEK_MS;
	const bars = await barsOf(week, end);
	const results = week.picks.flatMap((p) => {
		const bar = bars.get(String(p.contractId));
		return bar ? [{ ...bar, contractId: p.contractId }] : [];
	});
	const closed = await GuildContractWeekModel.findOneAndUpdate(
		{ _id: week._id, closedAt: null },
		{ $set: { closedAt: new Date(nowMs), results } },
		{ returnDocument: "after" }
	).lean<WeekLean>();
	// Someone else closed it first: theirs is the frozen one.
	return (
		closed ??
		(await GuildContractWeekModel.findById(week._id).lean<WeekLean>()) ??
		week
	);
}

/** The close job: freeze every ended week not closed yet. */
export async function closeEndedGuildContractWeeks(
	nowMs = Date.now(),
	signal?: AbortSignal
): Promise<number> {
	const rows = await GuildContractWeekModel.find({
		closedAt: null,
		weekStart: { $lte: new Date(weekStart(nowMs) - WEEK_MS) },
	})
		.sort({ weekStart: 1, _id: 1 })
		.limit(CLOSE_BATCH)
		.lean<WeekLean[]>();
	let closed = 0;
	for (const row of rows) {
		if (signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one week at a time keeps the database load flat and honours the abort signal
		await closeWeek(row, nowMs);
		closed += 1;
	}
	return closed;
}

/** GET /:tag/contracts/last-week: last week's frozen bars (members only). */
export async function guildContractLastWeek(
	tag: string,
	viewerId: string,
	nowMs = Date.now()
): Promise<GuildContractLastWeek> {
	const guild = await loadGuildByTag(tag);
	await requireMember(guild, viewerId);
	const start = weekStart(nowMs) - WEEK_MS;
	let week = await weekRow(guild._id, start);
	if (week && !week.closedAt) {
		week = await closeWeek(week, nowMs);
	}
	const bars = new Map<string, Bar>(
		(week?.results ?? []).map((r) => {
			const { contractId, ...bar } = r;
			return [String(contractId), bar];
		})
	);
	return {
		contracts: week ? await toDtos(week, bars) : [],
		weekEnd: iso(start + WEEK_MS),
		weekStart: iso(start),
	};
}
