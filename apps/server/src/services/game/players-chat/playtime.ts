// `playtime:*` hot counters (ARCHITECTURE.md §6, §6.1, row 21–24 of §16).
//
// titan-players adds `playtime:<team>` seconds every 10 s per player, plus
// `playtime:afk` while the idle detector flags the player (a subset of the
// team seconds). This handler, inside the `counters.delta` transaction:
// - clamps the team seconds of one flush to the flushed window (+ burst) and
//   to 24 h per wall-clock day across all servers (the per-key caps of the
//   contract already ran; this is the cross-key cap);
// - adds them to the daily bucket (`GamePlaytimeDay`) and to `ServerPlaytime`
//   (legacy `mostactive`);
// - recomputes the weekly hours (hot path `social.weeklyHours`) and claims the
//   weekly 10/25/50 h rewards once per week (`Profile.weekly.h5|h15|h30`,
//   reset by the `reset-weekly-rewards` job) through the reward kernel, on the
//   claim path titan.tf shares (weekly-claim.ts);
// - adds the active seconds by game mode and class to the same bucket, for the
//   Maniac titles (active-time.ts);
// - adds the seconds that count for the battle streak, with the kills of the
//   same report (battle-streak.ts);
// - hands the clamped seconds to registered listeners (economy derives the
//   time-based rewards from the non-AFK seconds, §6.1). Those that count in the
//   player's state row share one read and one save of it (#4610).
import { hoursPlayed } from "@hype/contracts/achievements";
import { GamePlaytimeDayModel, ServerPlaytimeModel } from "@hype/db";
import {
	PLAYTIME_KEYS,
	type PlaytimeKey,
	playtimeCounter,
	WEEKLY_REWARD_TIERS,
} from "@hype/game-contract";

import { tierStepsSoon } from "../../achievements/sync-soon";
import { sharePlaytime } from "../../social/moment-events-more";
import { type PlayerState, playerStateOf } from "../core/player-state";
import {
	type CounterWindow,
	type EventCtx,
	registerCounterPrefix,
} from "../core/registry";
import {
	type ActiveEntry,
	activeIncrements,
	activeOf,
	activeSeconds,
	mostPlayedClass,
} from "./active-time";
import {
	BATTLE_DAY_FIELDS,
	type BattleDay,
	battleSeconds,
	killsWithPlay,
	settleBattleDay,
} from "./battle-streak";
import { bucketExpiresAt, daysBefore, hoursOf, utcDay } from "./util";
import { claimEarnedTiers, isTierClaimed } from "./weekly-claim";

/** Seconds per day that may count (24 h across every server). */
export const MAX_SECONDS_PER_DAY = 86_400;
const TEAM_KEYS = ["red", "blu", "spectator"] as const;
type TeamKey = (typeof TEAM_KEYS)[number];

export interface PlaytimeSeconds {
	afk: number;
	/** The class played most in this flush; null when the game named none. */
	className?: string | null;
	team: Record<TeamKey, number>;
	/** red + blu + spectator after clamping. */
	total: number;
}

/** Called inside the event transaction after the seconds were recorded. */
export type PlaytimeListener = (
	ctx: EventCtx,
	input: PlaytimeSeconds & { window: { from: Date; to: Date } }
) => Promise<void>;

/** What a part that counts in the player's state row gets. */
export type PlaytimeCount = PlaytimeSeconds & {
	/** The player's row: read it here and set fields, never save it. */
	state: PlayerState;
	window: Pick<CounterWindow, "from" | "sessionStartedAt" | "to">;
};

/** Pays what a part counted, once the player's state row is saved. */
export type PlaytimePay = () => Promise<void>;

/**
 * A listener in two steps (#4610): it counts in the player's state row, which
 * all parts share, and returns what pays for it.
 */
export type PlaytimePart = (
	ctx: EventCtx,
	input: PlaytimeCount
) => Promise<PlaytimePay | undefined>;

const parts: PlaytimePart[] = [];

/**
 * Subscribe to the clamped playtime seconds of every `counters.delta`
 * (time-based rewards use `total`, AFK included since #799). Exported to other domains
 * through `services/game/players-chat/index.ts`.
 */
export function onPlaytime(listener: PlaytimeListener): void {
	parts.push((ctx, input) => Promise.resolve(() => listener(ctx, input)));
}

/**
 * `onPlaytime` for a listener that counts in the player's state row. First all
 * parts count, then the row is saved once, then they pay in the same order.
 */
export function onPlaytimeCount(part: PlaytimePart): void {
	parts.push(part);
}

/** Seconds connected in the last `days` UTC days (today included). */
export async function secondsSince(
	steamId: string,
	now: Date,
	days: number
): Promise<number> {
	const rows = await GamePlaytimeDayModel.find(
		{ day: { $gte: daysBefore(now, days - 1) }, steamId },
		{ total: 1 }
	).lean<{ total?: number }[]>();
	return rows.reduce((sum, r) => sum + (r.total ?? 0), 0);
}

/** Weekly reward tiers claimed in the week of `now` (`Profile.weekly`). */
export function weeklyClaims(
	weekly: Record<string, unknown> | null | undefined,
	now: Date
): Record<(typeof WEEKLY_REWARD_TIERS)[number]["key"], boolean> {
	const out = { h10: false, h25: false, h50: false };
	for (const tier of WEEKLY_REWARD_TIERS) {
		out[tier.key] = isTierClaimed(weekly?.[tier.flag], now);
	}
	return out;
}

function parse(entries: { delta: number; key: string; parts: string[] }[]): {
	active: ActiveEntry[];
	ignored: string[];
	seconds: Record<PlaytimeKey, number>;
} {
	const seconds: Record<PlaytimeKey, number> = {
		afk: 0,
		blu: 0,
		red: 0,
		spectator: 0,
	};
	const ignored: string[] = [];
	const active: ActiveEntry[] = [];
	for (const e of entries) {
		const key = e.parts[0] as PlaytimeKey;
		const played = activeOf(e);
		if (e.parts.length === 1 && PLAYTIME_KEYS.includes(key)) {
			seconds[key] += e.delta;
		} else if (played) {
			active.push(played);
		} else {
			ignored.push(e.key);
		}
	}
	return { active, ignored, seconds };
}

/** Clamp the team seconds (in key order) to `budget`; AFK never exceeds the kept team seconds. */
function clampTo(
	seconds: Record<PlaytimeKey, number>,
	budget: number
): { clamped: boolean; kept: PlaytimeSeconds } {
	let left = Math.max(0, Math.floor(budget));
	let clamped = false;
	const team = { blu: 0, red: 0, spectator: 0 };
	for (const k of TEAM_KEYS) {
		const v = Math.min(seconds[k], left);
		clamped ||= v < seconds[k];
		team[k] = v;
		left -= v;
	}
	const total = team.red + team.blu + team.spectator;
	const afk = Math.min(seconds.afk, total);
	clamped ||= afk < seconds.afk;
	return { clamped, kept: { afk, team, total } };
}

/** Let every part count, save the player's state row once, then let them pay. */
async function runParts(ctx: EventCtx, input: PlaytimeCount): Promise<void> {
	const pays: PlaytimePay[] = [];
	for (const part of parts) {
		// biome-ignore lint/performance/noAwaitInLoops: listeners run in order in the event transaction
		const pay = await part(ctx, input);
		if (pay) {
			pays.push(pay);
		}
	}
	// Before anything is paid: a payment reads the row (the perks of the pet) and
	// writes in it (XP, the day totals of a pet task).
	await input.state.save();
	for (const pay of pays) {
		// biome-ignore lint/performance/noAwaitInLoops: listeners run in order in the event transaction
		await pay();
	}
}

async function handlePlaytime(
	ctx: EventCtx,
	entries: { delta: number; key: string; parts: string[] }[],
	window: CounterWindow
): Promise<{ ignored?: string[] }> {
	const steamId = ctx.steamId as string;
	const { active, ignored, seconds } = parse(entries);
	const cap = playtimeCounter.cap ?? {
		burst: 30,
		perDay: 86_400,
		perMinute: 60,
	};
	// Cross-key window cap: one player is on one team at a time.
	const to = Math.min(window.to.getTime(), ctx.occurredAt.getTime());
	const elapsed = Math.max(0, (to - window.from.getTime()) / 1000);
	const day = utcDay(ctx.receivedAt);
	const before = await secondsBefore(ctx, steamId, day);
	const leftToday = MAX_SECONDS_PER_DAY - before.today;
	let budget = Math.max(0, Math.min(elapsed + cap.burst, leftToday));
	// Cross-key, session-cumulative: one burst per session, never per event.
	if (window.allow) {
		const teamSeconds = seconds.red + seconds.blu + seconds.spectator;
		budget = window.allow(
			"playtime",
			Math.min(Math.floor(budget), Math.max(0, teamSeconds)),
			cap.perMinute,
			cap.burst
		);
	}
	const { clamped, kept } = clampTo(seconds, budget);
	if (clamped) {
		ctx.audit({ clamped: true, playtimeClamp: { elapsed, leftToday } });
	}
	if (kept.total === 0 && kept.afk === 0) {
		return { ignored };
	}
	const today = await GamePlaytimeDayModel.findOneAndUpdate(
		{ day, steamId },
		{
			$inc: {
				...kept.team,
				...activeIncrements(active, activeSeconds(ctx, kept)),
				active: battleSeconds(ctx, kept),
				afk: kept.afk,
				total: kept.total,
				// The kills of the same report count in the same bucket.
				...killsWithPlay(ctx, window.entriesOf?.("stat") ?? []),
			},
			$setOnInsert: { expiresAt: bucketExpiresAt(day), userId: ctx.userId },
		},
		{
			projection: BATTLE_DAY_FIELDS,
			returnDocument: "after",
			session: ctx.session,
			upsert: true,
		}
	).lean<BattleDay>();
	if (kept.total > 0) {
		const played = await ServerPlaytimeModel.findOneAndUpdate(
			{ steamId },
			{
				$inc: { ...kept.team, total: kept.total },
				$setOnInsert: { userId: ctx.userId },
			},
			{
				projection: { total: 1 },
				returnDocument: "after",
				session: ctx.session,
				upsert: true,
			}
		).lean<{ total?: number }>();
		const total = played?.total ?? 0;
		if (ctx.userId) {
			await sharePlaytime(ctx.userId, total - kept.total, total, {
				now: ctx.occurredAt,
				session: ctx.session,
			});
			tierStepsSoon(
				ctx.userId,
				[
					{
						achievement: "overtime",
						after: hoursPlayed(total),
						before: hoursPlayed(total - kept.total),
					},
				],
				ctx.session
			);
		}
	}
	const weekly = before.week + kept.total;
	ctx.hot(steamId, "social.weeklyHours", hoursOf(weekly));
	if ((await claimEarnedTiers(ctx, steamId, weekly)).length > 0) {
		ctx.touch(steamId, "social");
	}
	const className = mostPlayedClass(active);
	const state = window.state ?? playerStateOf(ctx);
	await runParts(ctx, { ...kept, className, state, window });
	await settleBattleDay(ctx, today);
	return { ignored };
}

/** Seconds of `day` and of the 7 days up to it, before this event adds its own. */
async function secondsBefore(
	ctx: EventCtx,
	steamId: string,
	day: string
): Promise<{ today: number; week: number }> {
	const rows = await GamePlaytimeDayModel.find(
		{ day: { $gte: daysBefore(ctx.receivedAt, 6) }, steamId },
		{ day: 1, total: 1 },
		{ session: ctx.session }
	).lean<{ day: string; total?: number }[]>();
	return {
		today: rows.find((r) => r.day === day)?.total ?? 0,
		week: rows.reduce((sum, r) => sum + (r.total ?? 0), 0),
	};
}

export function registerPlaytime(): void {
	registerCounterPrefix("playtime", handlePlaytime);
}
