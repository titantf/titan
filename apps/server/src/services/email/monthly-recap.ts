// The monthly recap email (templates/recap.ts monthlyRecap): the finished UTC
// calendar month of every player with recap mail on who played in it. Every
// number comes from the records the site already keeps; one that is not
// recorded stays null and the mail leaves it out.
//
// When: from the 2nd to the 4th of the next month, between 09:00 and 20:00 in
// the player's own time zone (the 1st belongs to the season result). One mail
// per player and month (idempotency key `monthly-recap:<userId>:<YYYY-MM>`).
import { ledgerGroupOf } from "@hype/contracts/ledger";
import {
	EmailOutboxModel,
	GamePlaytimeDayModel,
	LedgerEntryModel,
	mongoose,
	type RebirthDoc,
	RebirthModel,
	SeasonModel,
	SeasonPlayerModel,
	ServerDisconnectModel,
	XpDayModel,
} from "@hype/db";

import { Failures } from "../../lib/failures";
import { localDate } from "../core/birthday";
import { calculateLevel } from "../core/level";
import { monthIndex, monthStartOfIndex } from "../progression/seasons/clock";
import {
	seasonExcludedIds,
	withoutExcluded,
} from "../progression/seasons/excluded";
import { latestSeason, type SeasonLean } from "../progression/seasons/seasons";
import { standingOf } from "../progression/seasons/standing";
import { standingRanks } from "../stats/player-standing";
import { emailSendConfig } from "./config";
import { enqueueEmail } from "./outbox";
import {
	inSendHours,
	openRecapPlayers,
	type RecapPlayer,
} from "./recap-players";
import type { MonthlyRecapData } from "./templates/recap";

/** Local days of the month the recap goes out on. */
const FIRST_DAY = 2;
const LAST_DAY = 4;
/** The last UTC day on which it can still be day 4 somewhere. */
const LAST_UTC_DAY = LAST_DAY + 1;
/** Less than a minute played is no month to look back on. */
const MIN_PLAY_SECONDS = 60;
const STEAM_ID64 = /^\d{17}$/;
const NOT_BLANK = /\S/;

/** One finished UTC calendar month. */
interface Month {
	/** First moment after the month. */
	end: Date;
	/** `YYYY-MM`. */
	key: string;
	previousKey: string;
	start: Date;
}

const keyOfMonth = (start: Date): string => start.toISOString().slice(0, 7);

/** The UTC month before the one `now` is in. */
export function finishedMonth(now: Date): Month {
	const index = monthIndex(now);
	const start = monthStartOfIndex(index - 1);
	return {
		end: monthStartOfIndex(index),
		key: keyOfMonth(start),
		previousKey: keyOfMonth(monthStartOfIndex(index - 2)),
		start,
	};
}

/** Whether the recap is due at `now` for a player in `timezone`. */
export function monthlyRecapDue(now: Date, timezone?: string | null): boolean {
	const { day } = localDate(now, timezone);
	return day >= FIRST_DAY && day <= LAST_DAY && inSendHours(now, timezone);
}

const keyOf = (userId: string, month: string) =>
	`monthly-recap:${userId}:${month}`;

/** Seconds played in the month, per SteamID (all of these players at once). */
async function playSecondsOf(
	steamIds: readonly string[],
	month: Month
): Promise<Map<string, number>> {
	const rows = await GamePlaytimeDayModel.aggregate<{
		_id: string;
		total: number;
	}>([
		{
			$match: {
				day: { $gte: `${month.key}-01`, $lte: `${month.key}-31` },
				steamId: { $in: [...steamIds] },
			},
		},
		{ $group: { _id: "$steamId", total: { $sum: "$total" } } },
	]);
	return new Map(rows.map((r) => [r._id, Math.floor(r.total)]));
}

/**
 * The level the profile showed at the end of the month, and the level-ups of
 * the month. A rebirth starts the level over (core/shown-level.ts); one after
 * the month changes neither.
 */
async function levelsOf(
	userId: string,
	month: Month,
	xp: { atEnd: number; atStart: number }
): Promise<{ gained: number; level: number }> {
	const rebirths = await RebirthModel.find({ at: { $lt: month.end }, userId })
		.select({ _id: 0, at: 1, levelAfter: 1, levelBefore: 1, spentXp: 1 })
		.sort({ from: 1 })
		.lean<
			Pick<RebirthDoc, "at" | "levelAfter" | "levelBefore" | "spentXp">[]
		>();
	const levelAt = (total: number, done: readonly { spentXp: number }[]) =>
		calculateLevel(
			Math.max(
				0,
				done.reduce((left, r) => left - r.spentXp, total)
			)
		);
	const level = levelAt(xp.atEnd, rebirths);
	let from = levelAt(
		xp.atStart,
		rebirths.filter((r) => r.at < month.start)
	);
	let gained = 0;
	for (const r of rebirths.filter(({ at }) => at >= month.start)) {
		gained += Math.max(0, r.levelBefore - from);
		from = r.levelAfter;
	}
	return { gained: gained + Math.max(0, level - from), level };
}

/**
 * XP and levels of the month. `Profile.score` is the total of today, so the
 * total at the end of the month is it without the XP of the days since.
 */
async function xpOf(
	player: RecapPlayer,
	month: Month
): Promise<{
	level: number;
	levelsGained: number | null;
	xpGained: number | null;
}> {
	const days = await XpDayModel.find({
		date: { $gte: `${month.key}-01` },
		steamId: player.steamId,
	})
		.select({ _id: 0, date: 1, xp: 1 })
		.lean<{ date: string; xp: number }[]>();
	const inMonth = days.filter((d) => d.date.startsWith(month.key));
	const sum = (rows: readonly { xp: number }[]) =>
		Math.floor(rows.reduce((total, d) => total + d.xp, 0));
	const gained = sum(inMonth);
	const atEnd = Math.max(0, player.score - (sum(days) - gained));
	const atStart = atEnd - gained;
	const levels = await levelsOf(player.userId, month, { atEnd, atStart });
	const known = inMonth.length > 0;
	return {
		level: levels.level,
		levelsGained: known && atStart >= 0 ? levels.gained : null,
		xpGained: known ? gained : null,
	};
}

/**
 * Credits earned: what the ledger books as rewards. Deposits, trades, sales
 * and winnings are not earnings.
 */
async function creditsEarnedOf(userId: string, month: Month): Promise<number> {
	const rows = await LedgerEntryModel.aggregate<{ _id: string; total: number }>(
		[
			{
				$match: {
					createdAt: { $gte: month.start, $lt: month.end },
					currency: "credits",
					delta: { $gt: 0 },
					userId: new mongoose.Types.ObjectId(userId),
				},
			},
			{ $group: { _id: "$reason", total: { $sum: "$delta" } } },
		]
	);
	return Math.floor(
		rows
			.filter((r) => ledgerGroupOf(r._id) === "rewards")
			.reduce((total, r) => total + r.total, 0)
	);
}

/** The server with the longest sessions that ended in the month. */
async function topServerOf(
	steamId: string,
	month: Month,
	playSeconds: number
): Promise<MonthlyRecapData["topServer"]> {
	const [top] = await ServerDisconnectModel.aggregate<{
		_id: string;
		total: number;
	}>([
		{
			$match: {
				createdAt: { $gte: month.start, $lt: month.end },
				hostname: { $regex: NOT_BLANK },
				sessionTime: { $gt: 0 },
				steamId,
			},
		},
		{ $group: { _id: "$hostname", total: { $sum: "$sessionTime" } } },
		{ $sort: { total: -1, _id: 1 } },
		{ $limit: 1 },
	]);
	return top
		? {
				name: top._id.trim().slice(0, 120),
				// A session that began the month before counts from the 1st.
				seconds: Math.min(Math.floor(top.total), playSeconds),
			}
		: null;
}

/** Overall and country rank as of now; none without XP. */
async function ranksOf(
	player: RecapPlayer
): Promise<MonthlyRecapData["ranks"]> {
	if (player.score <= 0) {
		return [];
	}
	const { country, overall } = await standingRanks({
		country: player.country,
		score: player.score,
	});
	return [
		{ board: "xp" as const, rank: Math.max(1, overall.rank) },
		...(country
			? [
					{
						board: "country" as const,
						label: country.name.slice(0, 80),
						rank: Math.max(1, country.rank),
					},
				]
			: []),
	];
}

/** What last month's recap mail said, for the comparison; null without one. */
async function previousOf(
	userId: string,
	month: Month
): Promise<MonthlyRecapData["previous"]> {
	const mail = await EmailOutboxModel.findOne({
		idempotencyKey: keyOf(userId, month.previousKey),
	})
		.select({ data: 1 })
		.lean<{
			data?: {
				creditsEarnedCents?: unknown;
				playSeconds?: unknown;
				xpGained?: unknown;
			};
		}>();
	if (!mail?.data) {
		return null;
	}
	const count = (value: unknown) =>
		typeof value === "number" && Number.isInteger(value) && value >= 0
			? value
			: null;
	return {
		creditsEarnedCents: count(mail.data.creditsEarnedCents),
		playSeconds: count(mail.data.playSeconds),
		xpGained: count(mail.data.xpGained),
	};
}

/** What the run reads once about the seasons. */
interface RecapSeasons {
	/** The season that was exactly this month: its kills are the month's. */
	ofMonth: number | null;
	/** Players with XP in `running`. */
	players: number;
	/**
	 * The season that ran in the month and still runs (staff moved its end). A
	 * season that ended has its own mail, and one that began after the month
	 * says nothing about it.
	 */
	running: SeasonLean | null;
}

async function recapSeasons(month: Month, now: Date): Promise<RecapSeasons> {
	const [latest, same] = await Promise.all([
		latestSeason(),
		SeasonModel.findOne({ endsAt: month.end, startsAt: month.start })
			.select({ number: 1 })
			.lean<{ number: number }>(),
	]);
	const running =
		latest &&
		latest.status === "active" &&
		latest.startsAt < month.end &&
		latest.endsAt > now
			? latest
			: null;
	const players = running
		? await SeasonPlayerModel.countDocuments({
				season: running.number,
				xp: { $gt: 0 },
				...withoutExcluded(await seasonExcludedIds()),
			})
		: 0;
	return { ofMonth: same?.number ?? null, players, running };
}

async function killsOf(
	steamId: string,
	season: number | null
): Promise<number | null> {
	if (season === null) {
		return null;
	}
	const row = await SeasonPlayerModel.findOne({ season, steamId })
		.select({ "stats.kills": 1 })
		.lean<{ stats?: { kills?: number } }>();
	return row?.stats?.kills ?? null;
}

async function seasonBlockOf(
	steamId: string,
	{ players, running }: RecapSeasons
): Promise<MonthlyRecapData["season"]> {
	const standing = running ? await standingOf(running, { steamId }) : null;
	// Rank 0: left out of the seasons by staff.
	if (!(running && standing && standing.rank > 0)) {
		return null;
	}
	return {
		badges: [],
		level: standing.level,
		name: running.name,
		number: running.number,
		players: Math.max(players, standing.rank),
		rank: standing.rank,
		xp: standing.xp,
	};
}

async function recapOf(
	player: RecapPlayer,
	playSeconds: number,
	month: Month,
	seasons: RecapSeasons
): Promise<MonthlyRecapData> {
	const { steamId, userId } = player;
	const [xp, creditsEarnedCents, topServer, ranks, previous, kills, season] =
		await Promise.all([
			xpOf(player, month),
			creditsEarnedOf(userId, month),
			topServerOf(steamId, month, playSeconds),
			ranksOf(player),
			previousOf(userId, month),
			killsOf(steamId, seasons.ofMonth),
			seasonBlockOf(steamId, seasons),
		]);
	return {
		...xp,
		creditsEarnedCents,
		kills,
		month: month.key,
		playSeconds,
		previous,
		ranks,
		season,
		steamId: STEAM_ID64.test(steamId) ? steamId : null,
		topServer,
	};
}

export interface MonthlyRecapRunStats {
	due: number;
	queued: number;
	skipped: number;
}

export interface MonthlyRecapRunOptions {
	enqueue?: typeof enqueueEmail;
	now?: Date;
	signal?: AbortSignal;
}

/** Queue the monthly recap emails that are due. */
export async function sendMonthlyRecapEmails(
	options: MonthlyRecapRunOptions = {}
): Promise<MonthlyRecapRunStats> {
	const now = options.now ?? new Date();
	const enqueue = options.enqueue ?? enqueueEmail;
	const stats: MonthlyRecapRunStats = { due: 0, queued: 0, skipped: 0 };
	if (now.getUTCDate() > LAST_UTC_DAY || !emailSendConfig()) {
		return stats;
	}
	const month = finishedMonth(now);
	const open = (
		await openRecapPlayers((id) => keyOf(id, month.key), now)
	).filter((p) => monthlyRecapDue(now, p.timezone));
	if (open.length === 0) {
		return stats;
	}
	const played = await playSecondsOf(
		open.map((p) => p.steamId),
		month
	);
	const due = open.flatMap((player) => {
		const playSeconds = played.get(player.steamId) ?? 0;
		return playSeconds >= MIN_PLAY_SECONDS ? [{ playSeconds, player }] : [];
	});
	if (due.length === 0) {
		return stats;
	}
	const seasons = await recapSeasons(month, now);
	const failures = new Failures();
	for (const { playSeconds, player } of due) {
		if (options.signal?.aborted) {
			break;
		}
		stats.due += 1;
		// biome-ignore lint/performance/noAwaitInLoops: one player at a time keeps the job light and lets the abort signal stop it between players
		const result = await failures.run(
			{ action: "email.monthly_recap_failed", userId: player.userId },
			async () =>
				enqueue({
					data: await recapOf(player, playSeconds, month, seasons),
					idempotencyKey: keyOf(player.userId, month.key),
					kind: "monthly-recap",
					userId: player.userId,
				})
		);
		stats[result?.status === "queued" ? "queued" : "skipped"] += 1;
	}
	failures.throwIfAny("monthly recaps could not be queued");
	return stats;
}
