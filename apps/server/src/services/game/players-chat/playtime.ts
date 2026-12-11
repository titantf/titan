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
//   reset by the `reset-weekly-rewards` job) through the reward kernel;
// - hands the clamped seconds to registered listeners (economy derives the
//   time-based rewards from the non-AFK seconds, §6.1).
import {
	GamePlaytimeDayModel,
	ProfileModel,
	ServerPlaytimeModel,
} from "@hype/db";
import type { PlaytimeKey } from "@hype/game-contract";
import {
	PLAYTIME_KEYS,
	playtimeCounter,
	WEEKLY_REWARD_TIERS,
} from "@hype/game-contract";
import type { CounterWindow, EventCtx } from "../core/registry";
import { registerCounterPrefix } from "../core/registry";
import { DAY_MS, dayStart, daysBefore, hoursOf, utcDay } from "./util";

/** Seconds per day that may count (24 h across every server). */
export const MAX_SECONDS_PER_DAY = 86_400;
/** Days a bucket is kept. */
const BUCKET_TTL_DAYS = 40;
const TEAM_KEYS = ["red", "blu", "spectator"] as const;
type TeamKey = (typeof TEAM_KEYS)[number];

export interface PlaytimeSeconds {
	afk: number;
	team: Record<TeamKey, number>;
	/** red + blu + spectator after clamping. */
	total: number;
}

/** Called inside the event transaction after the seconds were recorded. */
export type PlaytimeListener = (
	ctx: EventCtx,
	input: PlaytimeSeconds & { window: { from: Date; to: Date } }
) => Promise<void>;

const listeners: PlaytimeListener[] = [];

/**
 * Subscribe to the clamped playtime seconds of every `counters.delta`
 * (economy's time-based rewards use `total - afk`). Exported to other domains
 * through `services/game/players-chat/index.ts`.
 */
export function onPlaytime(listener: PlaytimeListener): void {
	listeners.push(listener);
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

/** Weekly reward tiers claimed this week (`Profile.weekly`). */
export function weeklyClaims(
	weekly: Record<string, unknown> | null | undefined
): Record<(typeof WEEKLY_REWARD_TIERS)[number]["key"], boolean> {
	const out = { h10: false, h25: false, h50: false };
	for (const tier of WEEKLY_REWARD_TIERS) {
		out[tier.key] = Number(weekly?.[tier.flag] ?? 0) !== 0;
	}
	return out;
}

function parse(entries: { delta: number; key: string; parts: string[] }[]): {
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
	for (const e of entries) {
		const key = e.parts[0] as PlaytimeKey;
		if (e.parts.length === 1 && PLAYTIME_KEYS.includes(key)) {
			seconds[key] += e.delta;
		} else {
			ignored.push(e.key);
		}
	}
	return { ignored, seconds };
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

async function claimWeeklyRewards(
	ctx: EventCtx,
	steamId: string,
	weeklySeconds: number
): Promise<boolean> {
	let claimedAny = false;
	for (const tier of WEEKLY_REWARD_TIERS) {
		if (weeklySeconds < tier.hours * 3600) {
			continue;
		}
		// Atomic claim: only the transaction that flips the flag grants.
		// biome-ignore lint/performance/noAwaitInLoops: tiers are claimed in order in one transaction
		const flipped = await ProfileModel.updateOne(
			{ [`weekly.${tier.flag}`]: { $nin: [1, true] }, userId: ctx.userId },
			{ $set: { [`weekly.${tier.flag}`]: 1 } },
			{ session: ctx.session }
		);
		if (flipped.modifiedCount !== 1) {
			continue;
		}
		claimedAny = true;
		await ctx.rewards.grant(
			ctx.userId as NonNullable<EventCtx["userId"]>,
			tier.items.map((i) => ({ itemRef: i.itemRef, kind: "item", qty: i.qty })),
			{ reason: `weekly-${tier.hours}h` }
		);
		ctx.notice(steamId, "players.weeklyReward", {
			hours: tier.hours,
			label: tier.label,
			tier: tier.key,
		});
	}
	return claimedAny;
}

async function handlePlaytime(
	ctx: EventCtx,
	entries: { delta: number; key: string; parts: string[] }[],
	window: CounterWindow
): Promise<{ ignored?: string[] }> {
	const steamId = ctx.steamId as string;
	const { ignored, seconds } = parse(entries);
	const cap = playtimeCounter.cap ?? {
		burst: 30,
		perDay: 86_400,
		perMinute: 60,
	};
	// Cross-key window cap: one player is on one team at a time.
	const to = Math.min(window.to.getTime(), ctx.occurredAt.getTime());
	const elapsed = Math.max(0, (to - window.from.getTime()) / 1000);
	const day = utcDay(ctx.receivedAt);
	const bucket = await GamePlaytimeDayModel.findOne(
		{ day, steamId },
		{ total: 1 },
		{ session: ctx.session }
	).lean<{ total?: number }>();
	const leftToday = MAX_SECONDS_PER_DAY - (bucket?.total ?? 0);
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
	await GamePlaytimeDayModel.updateOne(
		{ day, steamId },
		{
			$inc: { ...kept.team, afk: kept.afk, total: kept.total },
			$setOnInsert: {
				expiresAt: new Date(dayStart(day).getTime() + BUCKET_TTL_DAYS * DAY_MS),
				userId: ctx.userId,
			},
		},
		{ session: ctx.session, upsert: true }
	);
	if (kept.total > 0) {
		await ServerPlaytimeModel.updateOne(
			{ steamId },
			{
				$inc: { ...kept.team, total: kept.total },
				$setOnInsert: { userId: ctx.userId },
			},
			{ session: ctx.session, upsert: true }
		);
	}
	const weekly = await secondsSinceTx(ctx, steamId, 7);
	ctx.hot(steamId, "social.weeklyHours", hoursOf(weekly));
	if (await claimWeeklyRewards(ctx, steamId, weekly)) {
		ctx.touch(steamId, "social");
	}
	for (const listener of listeners) {
		// biome-ignore lint/performance/noAwaitInLoops: listeners run in order in the event transaction
		await listener(ctx, { ...kept, window });
	}
	return { ignored };
}

/** `secondsSince` inside the event transaction (sees this event's own write). */
async function secondsSinceTx(
	ctx: EventCtx,
	steamId: string,
	days: number
): Promise<number> {
	const rows = await GamePlaytimeDayModel.find(
		{ day: { $gte: daysBefore(ctx.receivedAt, days - 1) }, steamId },
		{ total: 1 },
		{ session: ctx.session }
	).lean<{ total?: number }[]>();
	return rows.reduce((sum, r) => sum + (r.total ?? 0), 0);
}

export function registerPlaytime(): void {
	registerCounterPrefix("playtime", handlePlaytime);
}
