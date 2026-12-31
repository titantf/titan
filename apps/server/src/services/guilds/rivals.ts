// Guild rivals and trophies. Looks only: nothing here pays guild XP,
// credits or items (RIVAL_WIN_XP and PODIUM_XP are not paid).
// - Pairing (`matchGuildRivals`, rival-pairing.ts): every guild with members
//   gets a rival each Monday once last week is final (or 6 hours in at the
//   latest); an odd guild faces the closest paired guild one way.
// - Settling (`settleGuildRivals`): once a rival week is final, each row gets
//   both scores (0 without a score row) and `won` (a draw wins nothing). A
//   week that stays open holds everybody back for 6 hours at most; after that
//   only the rows with that guild on one side wait for it.
// - The HQ card reads this week's row and both guilds' running scores; last
//   week's results read the settled row.
// - Trophies come from what is stored: a placed week in the top three, a
//   closed week's picked contract at gold, a won rivalry.

import type {
	GuildFlagDto,
	GuildRivalResult,
	GuildRivalTrophies,
	GuildTrophy,
} from "@hype/contracts/guild-rivals";
import { weekScore } from "@hype/contracts/guilds-rules";
import { WEEK_MS, weekNumber, weekStart } from "@hype/contracts/guilds-week";
import {
	GuildContractWeekModel,
	GuildModel,
	GuildRivalModel,
	GuildWeekScoreModel,
} from "@hype/db";

import type { OwnerPageViewer } from "../../lib/owner-or-root";
import { iso, pointsOf, type WeekLean, weekRow } from "./contract-bars";
import { loadGuildByTag, type ObjectId } from "./guards";
import {
	type Look,
	matchGuildRivals,
	pairingOpen,
	RIVAL_WAIT_MS,
	weekFinal,
} from "./rival-pairing";
import { requireReader } from "./root-access";
import { memberPointsOf } from "./week-scores";

export {
	matchGuildRivals,
	RIVAL_AVERAGE_WEEKS,
	weekFinal,
} from "./rival-pairing";

/** Unsettled rows read per job run. */
const SETTLE_BATCH = 2000;
/** Trophies of each kind read for one guild. */
const TROPHIES_MAX = 60;

interface RivalLean {
	_id: ObjectId;
	guildId: ObjectId;
	ourActive: number;
	ourAverage: number;
	ourScore?: number | null;
	rival: Look;
	rivalId: ObjectId;
	settledAt?: Date | null;
	theirActive: number;
	theirAverage: number;
	theirScore?: number | null;
	weekStart: Date;
	won?: boolean | null;
}

type GuildLook = Look & { _id: ObjectId; memberCount?: number };

const LOOK = { color: 1, emblem: 1, memberCount: 1, name: 1, tag: 1 };

const flagOf = (id: ObjectId, look: Look): GuildFlagDto => ({
	color: look.color,
	emblem: look.emblem,
	id: String(id),
	name: look.name,
	tag: look.tag,
});

/** Stored scores of one week, by guild id (guilds without a row are absent). */
async function scoresOf(
	startMs: number,
	guildIds: ObjectId[]
): Promise<Map<string, number>> {
	const rows = await GuildWeekScoreModel.find(
		{ guildId: { $in: guildIds }, weekStart: new Date(startMs) },
		{ guildId: 1, score: 1 }
	).lean<{ guildId: ObjectId; score: number }[]>();
	return new Map(rows.map((r) => [String(r.guildId), r.score]));
}

/**
 * The rows of an ended rival week that can be settled: all of them once the
 * week is final. RIVAL_WAIT_MS after its end, a week that is still open keeps
 * back only the rows its guild is part of.
 */
async function readyRows(
	startMs: number,
	rows: RivalLean[],
	nowMs: number
): Promise<RivalLean[]> {
	if (await weekFinal(startMs, nowMs)) {
		return rows;
	}
	if (nowMs < startMs + WEEK_MS + RIVAL_WAIT_MS) {
		return [];
	}
	const open = await GuildContractWeekModel.distinct("guildId", {
		closedAt: null,
		weekStart: new Date(startMs),
	});
	const stuck = new Set(open.map(String));
	return rows.filter(
		(r) => !(stuck.has(String(r.guildId)) || stuck.has(String(r.rivalId)))
	);
}

/** Settle the rows of one ended rival week that are ready; returns rows written. */
async function settleWeek(
	startMs: number,
	open: RivalLean[],
	nowMs: number
): Promise<number> {
	const rows = await readyRows(startMs, open, nowMs);
	if (rows.length === 0) {
		return 0;
	}
	const scores = await scoresOf(
		startMs,
		rows.flatMap((r) => [r.guildId, r.rivalId])
	);
	const at = new Date(nowMs);
	await GuildRivalModel.bulkWrite(
		rows.map((row) => {
			const ours = scores.get(String(row.guildId)) ?? 0;
			const theirs = scores.get(String(row.rivalId)) ?? 0;
			return {
				updateOne: {
					filter: { _id: row._id, settledAt: null },
					update: {
						$set: {
							ourScore: ours,
							settledAt: at,
							theirScore: theirs,
							won: ours > theirs,
						},
					},
				},
			};
		})
	);
	return rows.length;
}

/** Write both scores and the winner of every ended rivalry that is ready. */
export async function settleGuildRivals(nowMs = Date.now()): Promise<number> {
	const open = await GuildRivalModel.find(
		{ settledAt: null, weekStart: { $lt: new Date(weekStart(nowMs)) } },
		{ guildId: 1, rivalId: 1, weekStart: 1 }
	)
		.limit(SETTLE_BATCH)
		.lean<RivalLean[]>();
	const weeks = [...new Set(open.map((r) => r.weekStart.getTime()))];
	let settled = 0;
	for (const ms of weeks) {
		const rows = open.filter((r) => r.weekStart.getTime() === ms);
		// biome-ignore lint/performance/noAwaitInLoops: one week at a time keeps the database load flat
		settled += await settleWeek(ms, rows, nowMs);
	}
	return settled;
}

/** The job's part (jobs/pkg-guilds.ts): settle ended rivalries, then pair this week. */
export async function runGuildRivals(
	nowMs = Date.now()
): Promise<{ matched: number; settled: number }> {
	const settled = await settleGuildRivals(nowMs);
	const matched = await matchGuildRivals(nowMs);
	return { matched, settled };
}

/** A guild's score of this week so far, counted as the week's close will. */
async function runningScore(
	guildId: ObjectId,
	startMs: number,
	nowMs: number
): Promise<number> {
	const week: WeekLean | null = await weekRow(guildId, startMs);
	if (!week) {
		return 0;
	}
	const members = memberPointsOf(week, await pointsOf(week, nowMs));
	return weekScore(members.map((m) => m.points)).score;
}

/** The rival's flag now; null once it is gone (callers use the paired snapshot). */
async function rivalLook(row: RivalLean): Promise<GuildLook | null> {
	return await GuildModel.findById(row.rivalId, LOOK).lean<GuildLook>();
}

/** Last week's rivalry of a guild for its results page; null without one. */
export async function guildRivalResult(
	guildId: ObjectId,
	startMs: number
): Promise<GuildRivalResult | null> {
	const row = await GuildRivalModel.findOne({
		guildId,
		weekStart: new Date(startMs),
	}).lean<RivalLean>();
	if (!row) {
		return null;
	}
	const [now, scores] = await Promise.all([
		rivalLook(row),
		row.settledAt ? null : scoresOf(startMs, [row.guildId, row.rivalId]),
	]);
	return {
		guild: flagOf(row.rivalId, now ?? row.rival),
		ourScore: scores?.get(String(row.guildId)) ?? row.ourScore ?? 0,
		theirScore: scores?.get(String(row.rivalId)) ?? row.theirScore ?? 0,
	};
}

const KIND_ORDER: GuildTrophy["kind"][] = [
	"week-1",
	"week-2",
	"week-3",
	"rival-cup",
	"gold-contract",
];

const trophy = (
	kind: GuildTrophy["kind"],
	startMs: number,
	extra: Partial<Pick<GuildTrophy, "contract" | "of" | "rivalTag">> & {
		key?: string;
	} = {}
): GuildTrophy => ({
	contract: extra.contract ?? null,
	id: `${kind}-${startMs}${extra.key ? `-${extra.key}` : ""}`,
	kind,
	of: extra.of ?? null,
	rivalTag: extra.rivalTag ?? null,
	weekStart: iso(startMs),
	wonAt: iso(startMs + WEEK_MS),
});

/** One trophy per picked contract of a closed week that reached gold. */
function goldTrophies(row: WeekLean): GuildTrophy[] {
	const names = new Map(row.picks.map((p) => [String(p.contractId), p.name]));
	return row.results
		.filter((r) => r.medal === "gold")
		.map((r) =>
			trophy("gold-contract", row.weekStart.getTime(), {
				contract: names.get(String(r.contractId)) ?? null,
				key: String(r.contractId),
			})
		);
}

/**
 * What a guild has won, newest first: top three weeks (once placed), picked
 * contracts closed at gold, won rivalries. `onlyWeekMs` keeps one week.
 */
export async function guildTrophies(
	guildId: ObjectId,
	onlyWeekMs?: number
): Promise<GuildTrophy[]> {
	const week =
		onlyWeekMs === undefined ? {} : { weekStart: new Date(onlyWeekMs) };
	const newest = { weekStart: -1 as const };
	const placed = { $gte: 1, $lte: 3 };
	const [podium, gold, cups] = await Promise.all([
		GuildWeekScoreModel.find(
			{ guildId, place: placed, placedAt: { $ne: null }, ...week },
			{ of: 1, place: 1, weekStart: 1 }
		)
			.sort(newest)
			.limit(TROPHIES_MAX)
			.lean<{ of?: number; place: number; weekStart: Date }[]>(),
		GuildContractWeekModel.find(
			{ closedAt: { $ne: null }, guildId, "results.medal": "gold", ...week },
			{ picks: 1, results: 1, weekStart: 1 }
		)
			.sort(newest)
			.limit(TROPHIES_MAX)
			.lean<WeekLean[]>(),
		GuildRivalModel.find(
			{ guildId, won: true, ...week },
			{ rival: 1, weekStart: 1 }
		)
			.sort(newest)
			.limit(TROPHIES_MAX)
			.lean<RivalLean[]>(),
	]);
	const all: GuildTrophy[] = [
		...podium.map((row) => {
			const kind = `week-${row.place}` as GuildTrophy["kind"];
			return trophy(kind, row.weekStart.getTime(), { of: row.of ?? null });
		}),
		...gold.flatMap((row) => goldTrophies(row)),
		...cups.map((row) => {
			const at = row.weekStart.getTime();
			return trophy("rival-cup", at, { rivalTag: row.rival.tag });
		}),
	];
	return all.sort(
		(a, b) =>
			b.weekStart.localeCompare(a.weekStart) ||
			KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
	);
}

/**
 * GET /:tag/rival-trophies (members, and root): this week's rival with both running
 * scores, whether this week is paired yet, and the trophy shelf.
 */
export async function guildRivalTrophies(
	tag: string,
	viewer: OwnerPageViewer,
	nowMs = Date.now()
): Promise<GuildRivalTrophies> {
	const guild = await loadGuildByTag(tag);
	await requireReader(guild, viewer);
	const start = weekStart(nowMs);
	const [row, trophies] = await Promise.all([
		GuildRivalModel.findOne({
			guildId: guild._id,
			weekStart: new Date(start),
		}).lean<RivalLean>(),
		guildTrophies(guild._id),
	]);
	const week = {
		endsAt: iso(start + WEEK_MS),
		number: weekNumber(start),
		startsAt: iso(start),
	};
	if (!row) {
		// Every guild gets a rival once pairing opens (the job runs every 10
		// minutes); "picked, and none for you" only when no other guild exists.
		const [open, other] = await Promise.all([
			pairingOpen(start, nowMs),
			GuildModel.exists({ _id: { $ne: guild._id }, memberCount: { $gte: 1 } }),
		]);
		return {
			matched: open && !other,
			rival: null,
			trophies,
			week,
		};
	}
	const [now, ourScore, theirScore] = await Promise.all([
		rivalLook(row),
		runningScore(row.guildId, start, nowMs),
		runningScore(row.rivalId, start, nowMs),
	]);
	return {
		matched: true,
		rival: {
			guild: flagOf(row.rivalId, now ?? row.rival),
			matchedOn: {
				ourActive: row.ourActive,
				ourAverage: row.ourAverage,
				theirActive: row.theirActive,
				theirAverage: row.theirAverage,
			},
			memberCount: now?.memberCount ?? 0,
			ourScore,
			theirScore,
		},
		trophies,
		week,
	};
}
