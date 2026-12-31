// Counts whole UTC days into player_return_days (#2091): how many players
// connected, got in, stayed and came back. Run every night by the
// player-return job (jobs/pkg-stats.ts) and once for the past by
// scripts/backfill-player-return.ts. Every read has a filter, few fields, a
// limit and a time limit (#1876); a read that reaches its limit throws, so a
// day is never saved with a part of its players.
import {
	dayAfter,
	LAST_BACK_WINDOW,
	PLAYER_RETURN_SINCE,
} from "@hype/contracts/player-return";
import { utcDay } from "@hype/contracts/utc-day";
import {
	GamePlaytimeDayModel,
	GameServerModel,
	PlayerReturnDayModel,
	REFERRAL_STATUSES,
	ReferralModel,
	type ReferralStatus,
	ServerConnectModel,
} from "@hype/db";

import { serverModes } from "../game/server-admin/hop-modes";
import {
	countRows,
	type DayJoin,
	type DayPlay,
	type DayRow,
	dayPlayer,
} from "./count";

const MAX_MS = 15_000;
/** Far above a busy day (about 1,000 joins). */
const MAX_JOINS = 50_000;
/** Players in one `$in`. */
const CHUNK = 500;
/** Play time is deleted 40 days after its day; a day near that is not counted. */
const PLAY_KEPT_DAYS = 38;
/** The nights a day is counted again: until its last window is over. */
const RECENT_DAYS = LAST_BACK_WINDOW + 3;
/** A referral can still be paid or closed for 30 days. */
const REFERRAL_DAYS = 35;

export interface DayReferrals {
	closed: number;
	invited: number;
	paid: number;
	waiting: number;
}

export interface CountedDay {
	countedAt: Date;
	day: string;
	referrals: DayReferrals;
	rows: DayRow[];
}

const startOf = (day: string): Date => new Date(`${day}T00:00:00Z`);

function chunks<T>(list: readonly T[]): T[][] {
	const out: T[][] = [];
	for (let at = 0; at < list.length; at += CHUNK) {
		out.push(list.slice(at, at + CHUNK));
	}
	return out;
}

/** The last day that is over. */
export const lastDay = (now: Date): string => dayAfter(utcDay(now), -1);

/** Whether everything a day is counted from is still there. */
export const canCount = (day: string, now: Date): boolean =>
	day >= PLAYER_RETURN_SINCE &&
	day <= lastDay(now) &&
	day >= dayAfter(utcDay(now), -PLAY_KEPT_DAYS);

async function readJoins(day: string): Promise<DayJoin[]> {
	const joins = await ServerConnectModel.find(
		{ createdAt: { $gte: startOf(day), $lt: startOf(dayAfter(day, 1)) } },
		{
			_id: 0,
			entered: 1,
			launcher: 1,
			loadSeconds: 1,
			map: 1,
			server: 1,
			serverId: 1,
			steamId: 1,
		}
	)
		.sort({ createdAt: 1, _id: 1 })
		.limit(MAX_JOINS)
		.maxTimeMS(MAX_MS)
		.lean<DayJoin[]>();
	if (joins.length === MAX_JOINS) {
		throw new Error(`player-return: more than ${MAX_JOINS} joins on ${day}`);
	}
	return joins;
}

/** Earlier joins, play time and later joins of up to CHUNK players. */
async function readPlayers(day: string, steamIds: string[]) {
	const end = dayAfter(day, LAST_BACK_WINDOW);
	const playLimit = steamIds.length * (LAST_BACK_WINDOW + 1);
	const [known, plays, later] = await Promise.all([
		ServerConnectModel.aggregate<{ _id: string }>([
			{
				$match: {
					createdAt: { $lt: startOf(day) },
					steamId: { $in: steamIds },
				},
			},
			{ $group: { _id: "$steamId" } },
		]).option({ maxTimeMS: MAX_MS }),
		GamePlaytimeDayModel.find(
			{ day: { $gte: day, $lte: end }, steamId: { $in: steamIds } },
			{ _id: 0, afk: 1, day: 1, steamId: 1, total: 1 }
		)
			.limit(playLimit)
			.maxTimeMS(MAX_MS)
			.lean<DayPlay[]>(),
		ServerConnectModel.aggregate<{ _id: { day: string; steamId: string } }>([
			{
				$match: {
					createdAt: {
						$gte: startOf(dayAfter(day, 1)),
						$lt: startOf(dayAfter(end, 1)),
					},
					steamId: { $in: steamIds },
				},
			},
			{
				$group: {
					_id: {
						day: { $dateToString: { date: "$createdAt", format: "%Y-%m-%d" } },
						steamId: "$steamId",
					},
				},
			},
		]).option({ maxTimeMS: MAX_MS }),
	]);
	return {
		known: known.map((row) => row._id),
		later: later.map((row) => dayPlayer(row._id.day, row._id.steamId)),
		plays,
	};
}

/** The modes of the day's servers; a removed server has those of its map. */
async function readModes(joins: readonly DayJoin[]) {
	const ids = [
		...new Set(
			joins.flatMap(({ serverId }) => (serverId ? [String(serverId)] : []))
		),
	];
	const servers = await GameServerModel.find({ _id: { $in: ids } }, { tags: 1 })
		.limit(ids.length + 1)
		.maxTimeMS(MAX_MS)
		.lean<{ _id: unknown; tags?: string[] | null }[]>();
	const tags = new Map(
		servers.map((server) => [String(server._id), server.tags ?? []])
	);
	return (serverId: string, map: string) =>
		serverModes(tags.get(serverId) ?? [], map);
}

const NO_REFERRALS: DayReferrals = {
	closed: 0,
	invited: 0,
	paid: 0,
	waiting: 0,
};
const REFERRAL_FIELD: Record<ReferralStatus, "closed" | "paid" | "waiting"> = {
	capped: "closed",
	expired: "closed",
	paid: "paid",
	reopened: "waiting",
	waiting: "waiting",
};
const isStatus = (value: unknown): value is ReferralStatus =>
	(REFERRAL_STATUSES as readonly unknown[]).includes(value);

/** The referrals made on each day from `from` to `to`; a day without one is absent. */
async function readReferrals(
	from: string,
	to: string
): Promise<Map<string, DayReferrals>> {
	const groups = await ReferralModel.aggregate<{
		_id: { day: string; status?: string | null };
		count: number;
	}>([
		{
			$match: {
				createdAt: { $gte: startOf(from), $lt: startOf(dayAfter(to, 1)) },
			},
		},
		{
			$group: {
				_id: {
					day: { $dateToString: { date: "$createdAt", format: "%Y-%m-%d" } },
					status: "$status",
				},
				count: { $sum: 1 },
			},
		},
	]).option({ maxTimeMS: MAX_MS });
	const days = new Map<string, DayReferrals>();
	for (const { _id, count } of groups) {
		const day = days.get(_id.day) ?? { ...NO_REFERRALS };
		// A row without a status was paid when it was made (models/referral.ts).
		const field = isStatus(_id.status) ? REFERRAL_FIELD[_id.status] : "paid";
		day[field] += count;
		day.invited += count;
		days.set(_id.day, day);
	}
	return days;
}

/** Counts one day. Reads only. */
export async function countDay(
	day: string,
	now = new Date()
): Promise<CountedDay> {
	if (!canCount(day, now)) {
		throw new Error(`player-return: ${day} cannot be counted any more or yet`);
	}
	const joins = await readJoins(day);
	const steamIds = [...new Set(joins.map((join) => join.steamId))];
	const known = new Set<string>();
	const laterJoins = new Set<string>();
	const plays: DayPlay[] = [];
	for (const part of chunks(steamIds)) {
		// biome-ignore lint/performance/noAwaitInLoops: one part at a time, so a busy day does not load the database
		const read = await readPlayers(day, part);
		for (const steamId of read.known) {
			known.add(steamId);
		}
		for (const key of read.later) {
			laterJoins.add(key);
		}
		plays.push(...read.plays);
	}
	const [modesOf, referrals] = await Promise.all([
		readModes(joins),
		readReferrals(day, day),
	]);
	return {
		countedAt: now,
		day,
		referrals: referrals.get(day) ?? { ...NO_REFERRALS },
		rows: countRows({ day, joins, known, laterJoins, modesOf, plays }),
	};
}

/** Puts a count in place of the day's older one. */
export async function saveDay(counted: CountedDay): Promise<void> {
	await PlayerReturnDayModel.replaceOne({ day: counted.day }, counted, {
		upsert: true,
	});
}

/** Referrals of saved days whose status changed since. */
async function refreshReferrals(now: Date): Promise<number> {
	const to = lastDay(now);
	const from = dayAfter(to, 1 - REFERRAL_DAYS);
	const referrals = await readReferrals(from, to);
	if (referrals.size === 0) {
		return 0;
	}
	const result = await PlayerReturnDayModel.bulkWrite(
		[...referrals].map(([day, counts]) => ({
			updateOne: { filter: { day }, update: { $set: { referrals: counts } } },
		}))
	);
	return result.modifiedCount;
}

/** The nightly run: the days whose windows are open or have just ended. */
export async function saveRecentDays(
	now = new Date(),
	signal?: AbortSignal
): Promise<{ days: number; players: number; referralDays: number }> {
	let days = 0;
	let players = 0;
	for (let back = RECENT_DAYS - 1; back >= 0; back -= 1) {
		const day = dayAfter(lastDay(now), -back);
		if (!canCount(day, now)) {
			continue;
		}
		signal?.throwIfAborted();
		// biome-ignore lint/performance/noAwaitInLoops: one day at a time, so the job does not load the database
		const counted = await countDay(day, now);
		await saveDay(counted);
		days += 1;
		players += playersOf(counted);
	}
	return { days, players, referralDays: await refreshReferrals(now) };
}

/** The players of a count, for the logs. */
export const playersOf = (counted: CountedDay): number =>
	counted.rows.reduce((sum, row) => sum + row.connected, 0);
