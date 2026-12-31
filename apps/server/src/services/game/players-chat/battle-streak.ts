// Battle streak (#151): days in a row on which a player played enough on our
// servers and got kills. Not the play streak behind the avatar's fire
// (services/social/play-streaks.ts), which counts every day played and pays
// nothing, and not the posting streak of the site.
//
// - A day is the UTC day of the event's receive time, the day of the
//   `GamePlaytimeDay` bucket. The bucket keeps what counts: `active` (seconds
//   on a team, not AFK), `kills` (`stat:kills`; the plugin sends none for
//   bots) and `robots` (`stat:robotKills`, MvM only), so the streak can be
//   earned on the MvM servers too: `ROBOTS_PER_KILL` robots are one kill.
//   Idle, community and dev servers add to none of them.
// - The first event with both minimums reached counts the day: it moves
//   `GamePlayerSocial.battleStreak` to today and pays through the reward
//   kernel, in the same event transaction. The move matches only a streak
//   that is not on today yet, so a day never pays twice.
// - A missed day resets the streak. Nothing runs for that: a streak whose last
//   day is before yesterday reads as 0, as a player without one does.
import {
	type BattleStreak,
	ROBOTS_PER_KILL,
} from "@hype/contracts/progression";
import { GamePlayerSocialModel, GamePlaytimeDayModel } from "@hype/db";

import { playPaysNothing } from "../core/idle-server";
import type { CounterEntryInput, EventCtx } from "../core/registry";
import { bucketExpiresAt, daysBefore, ensureSocial, utcDay } from "./util";

/** What a day needs to count, and what it pays. The one place to change it. */
export const BATTLE_STREAK = {
	/** Day N pays N times this. */
	gemsPerDay: 5,
	/** Later days pay what this one does. */
	maxPaidDay: 7,
	/** Minutes on a team, not AFK. */
	minActiveMinutes: 20,
	minKills: 10,
} as const;

/** The part of a day bucket that counts here; missing on older ones. */
export interface BattleDay {
	active?: number;
	kills?: number;
	robots?: number;
}

/** The fields of `BattleDay`, for every read that settles or shows a day. */
export const BATTLE_DAY_FIELDS = { active: 1, kills: 1, robots: 1 } as const;

/** `GamePlayerSocial.battleStreak`; missing on older documents. */
interface StoredStreak {
	day?: string;
	days?: number;
}

/** Gems of the `day`th day in a row. */
export const battleStreakGems = (day: number): number =>
	Math.min(Math.max(day, 1), BATTLE_STREAK.maxPaidDay) *
	BATTLE_STREAK.gemsPerDay;

/** The kills of a day; robots left over wait for the next ones. */
export const battleKills = (day: BattleDay | null): number =>
	(day?.kills ?? 0) + Math.floor((day?.robots ?? 0) / ROBOTS_PER_KILL);

/** Did this day reach both minimums? */
export const isBattleDay = (day: BattleDay): boolean =>
	(day.active ?? 0) >= BATTLE_STREAK.minActiveMinutes * 60 &&
	battleKills(day) >= BATTLE_STREAK.minKills;

/** Days in a row as of `now`: 0 once a whole day was missed. */
export function streakDaysAt(
	stored: StoredStreak | null | undefined,
	now: Date
): number {
	const last = stored?.day ?? "";
	const alive = last === utcDay(now) || last === daysBefore(now, 1);
	return alive ? (stored?.days ?? 0) : 0;
}

/** Only play on our own servers counts, and none on an idle one. */
const playCounts = (ctx: EventCtx): boolean =>
	ctx.server.trust === "official" && !playPaysNothing(ctx.server);

/** The seconds of one flush that count: on a team, not AFK. */
export const battleSeconds = (
	ctx: EventCtx,
	played: { afk: number; team: { blu: number; red: number } }
): number =>
	playCounts(ctx)
		? Math.max(0, played.team.red + played.team.blu - played.afk)
		: 0;

/** The events whose kills are in today's bucket, by one run of the transaction. */
const killsSaved = new WeakSet<EventCtx>();

/** How often `stat:<key>` is in a report. */
const statOf = (entries: readonly CounterEntryInput[], key: string): number =>
	entries
		.filter(({ parts }) => parts.length === 1 && parts[0] === key)
		.reduce((sum, { delta }) => sum + Math.max(0, delta), 0);

/**
 * The kills and robots of a report that also has play time, for the write of
 * that play time to the same bucket (#4610). `countBattleKills` then leaves
 * them out. Undefined when there are none that count.
 */
export function killsWithPlay(
	ctx: EventCtx,
	stats: readonly CounterEntryInput[]
): { kills: number; robots: number } | undefined {
	const kills = statOf(stats, "kills");
	const robots = statOf(stats, "robotKills");
	const count = ctx.userId && kills + robots > 0 && playCounts(ctx);
	if (!count || killsSaved.has(ctx)) {
		return;
	}
	killsSaved.add(ctx);
	return { kills, robots };
}

/**
 * Add the kills and robots of one flush, if it had any, to today's bucket
 * (economy's `stat` handler), unless its play time was saved with them.
 */
export async function countBattleKills(
	ctx: EventCtx,
	{ kills = 0, robots = 0 }: { kills?: number; robots?: number }
): Promise<void> {
	const { session, steamId, userId } = ctx;
	if (!(steamId && kills + robots > 0 && playCounts(ctx))) {
		return;
	}
	if (killsSaved.has(ctx)) {
		return;
	}
	killsSaved.add(ctx);
	const day = utcDay(ctx.receivedAt);
	const today = await GamePlaytimeDayModel.findOneAndUpdate(
		{ day, steamId },
		{
			$inc: { kills, robots },
			$setOnInsert: { expiresAt: bucketExpiresAt(day), userId },
		},
		{
			projection: BATTLE_DAY_FIELDS,
			returnDocument: "after",
			session,
			upsert: true,
		}
	).lean<BattleDay>();
	await settleBattleDay(ctx, today);
}

/** Counts today and pays it, once, when its bucket reached both minimums. */
export async function settleBattleDay(
	ctx: EventCtx,
	bucket: BattleDay | null
): Promise<void> {
	const { receivedAt, session, steamId, userId } = ctx;
	if (!(steamId && userId && bucket && isBattleDay(bucket))) {
		return;
	}
	const today = utcDay(receivedAt);
	const social = await GamePlayerSocialModel.findOne(
		{ steamId },
		{ battleStreak: 1 },
		{ session }
	).lean<{ battleStreak?: StoredStreak }>();
	if ((social?.battleStreak?.day ?? "") >= today) {
		return;
	}
	if (!social) {
		await ensureSocial(steamId, userId, session);
	}
	const days = streakDaysAt(social?.battleStreak, receivedAt) + 1;
	const counted = await GamePlayerSocialModel.updateOne(
		{ "battleStreak.day": { $not: { $gte: today } }, steamId },
		{ $set: { battleStreak: { day: today, days } } },
		{ session }
	);
	if (counted.modifiedCount !== 1) {
		return;
	}
	await ctx.rewards.grant(
		userId,
		[{ amount: battleStreakGems(days), kind: "gems" }],
		{ reason: "streak.day" }
	);
}

/** The streak and today's progress, for `/dailies` and `!today`. */
export async function battleStreakOf(
	steamId: string,
	now: Date
): Promise<BattleStreak> {
	const today = utcDay(now);
	const [bucket, social] = await Promise.all([
		GamePlaytimeDayModel.findOne(
			{ day: today, steamId },
			BATTLE_DAY_FIELDS
		).lean<BattleDay>(),
		GamePlayerSocialModel.findOne({ steamId }, { battleStreak: 1 }).lean<{
			battleStreak?: StoredStreak;
		}>(),
	]);
	const days = streakDaysAt(social?.battleStreak, now);
	const doneToday = days > 0 && social?.battleStreak?.day === today;
	return {
		activeMinutes: Math.floor((bucket?.active ?? 0) / 60),
		days,
		doneToday,
		gems: battleStreakGems(doneToday ? days : days + 1),
		kills: battleKills(bucket),
		maxGems: battleStreakGems(BATTLE_STREAK.maxPaidDay),
		minKills: BATTLE_STREAK.minKills,
		minMinutes: BATTLE_STREAK.minActiveMinutes,
	};
}
