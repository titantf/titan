// Time-based rewards derived from `playtime:*` seconds (ARCHITECTURE.md §6.1).
// Replaces the legacy per-client timers (`Timer_DropGems` 180 s,
// `Timer_LuckyCoin` 60 s, `Timer_XP` 85 XP / 300 s) and revision 1's
// `economy.tick`.
//
// The `playtime` counter prefix belongs to players-chat. Economy subscribes
// through its `onPlaytimeCount` (see ./index.ts), which runs inside the same
// `counters.delta` transaction with the clamped seconds of the flush. All
// connected seconds (`total`, AFK seconds included, #799) earn gems, lucky
// coins and "Time Played" XP.
//
// Bounds: the seconds must fit inside the session's verified window
// (`GamePresence.startedAt` .. the event's `to`, plus one 10 s tick of slack),
// and at most 24 h of seconds earn rewards per player and wall-clock (UTC) day
// across all servers. On top, at most `LIMITS.maxTimeXpPerDay` base
// "Time Played" XP (before boosts) is granted per player and UTC day (#199);
// gems, lucky coins and every other XP reason are not limited by it
// (`accrual.timeXpToday`, same day key as `econDay`). Fractional progress
// carries over in `GamePlayerState.accrual` (gemSec, luckySec, xpSec). `afkXpSec` is the
// leftover of the old AFK share (before #799): it folds into `xpSec` once.
import { GamePlayerStateModel } from "@hype/db";
import { LIMITS } from "@hype/game-contract";
import { logEvent } from "../../../lib/request-log";
import { isPlusActive } from "../../core/badges";
import { seedXp } from "../../servers/auto-seed/rules";
import { autoSeedXpRate } from "../../servers/auto-seed/xp";

import type { PlayerAccrual } from "../core/player-state";
import type { EventCtx } from "../core/registry";
import type { Reward } from "../core/rewards";
import type { PlaytimeCount, PlaytimePay } from "../players-chat/playtime";
import {
	gemsPerDrop,
	luckyPerCoin,
	serverBoostState,
	TIME_RATES,
} from "./boosts";
import { localTime, utcDayKey } from "./clock";
import { ADS_FRESH_MS } from "./progress";

/** One plugin tick (playtime is added every 10 s). */
const WINDOW_SLACK_SECONDS = 10;

/** Base "Time Played" XP still grantable under the daily cap (never negative). */
export const timeXpAllowed = (
	earned: number,
	usedToday: number,
	cap: number = LIMITS.maxTimeXpPerDay
): number => Math.max(0, Math.min(earned, cap - usedToday));

export interface TimeXpToday {
	/** Base XP (before boosts) a player may earn from time played per UTC day. */
	cap: number;
	/** Base time XP earned so far this UTC day. */
	earned: number;
	/** Base time XP left today (0 = cap reached). */
	remaining: number;
	/** Unix seconds of the next UTC midnight, when the cap resets. */
	resetsAt: number;
}

/** Daily time XP cap state of an accrual on `now`'s UTC day. */
export function timeXpOf(
	acc: PlayerAccrual | undefined,
	now: Date
): TimeXpToday {
	const cap = LIMITS.maxTimeXpPerDay;
	const earned =
		acc?.econDay === utcDayKey(now) ? Math.max(0, acc.timeXpToday ?? 0) : 0;
	const midnight = new Date(now);
	midnight.setUTCHours(24, 0, 0, 0);
	return {
		cap,
		earned,
		remaining: Math.max(0, cap - earned),
		resetsAt: Math.floor(midnight.getTime() / 1000),
	};
}

/** `timeXpOf` for a player (today feed, #199). */
export async function timeXpToday(
	steamId: string,
	now = new Date()
): Promise<TimeXpToday> {
	const state = await GamePlayerStateModel.findOne(
		{ steamId },
		{ accrual: 1 }
	).lean<{ accrual?: PlayerAccrual }>();
	return timeXpOf(state?.accrual, now);
}

/** The seconds of the report inside the session; 0 when the session is not known. */
function verifiedWindowSeconds(
	ctx: EventCtx,
	window: PlaytimeCount["window"]
): number {
	if (!window.sessionStartedAt) {
		return 0;
	}
	const start = Math.max(
		window.from.getTime(),
		window.sessionStartedAt.getTime()
	);
	const end = Math.min(window.to.getTime(), ctx.occurredAt.getTime());
	return Math.max(0, Math.floor((end - start) / 1000)) + WINDOW_SLACK_SECONDS;
}

function divide(total: number, every: number) {
	return { drops: Math.floor(total / every), rest: total % every };
}

/**
 * Gems of one boosted gem drop for the event's player (legacy `Client_DropGems`):
 * base + event/raid/twilight/weekend-tag/Plus bonuses, + 1 when the player
 * reported the HTML MOTD enabled (ads) in the last 10 minutes.
 */
export async function gemsOfOneDrop(
	ctx: EventCtx,
	adsSeenAt: number | undefined
): Promise<number> {
	const state = await serverBoostState(ctx.server, ctx.occurredAt);
	const plusUntil = ctx.profile?.plusUntil ?? null;
	const at = ctx.occurredAt.getTime();
	const ads = adsSeenAt !== undefined && at - adsSeenAt <= ADS_FRESH_MS ? 1 : 0;
	return (
		gemsPerDrop({
			local: localTime(ctx.occurredAt, ctx.server.region),
			name: ctx.profile?.name ?? "",
			plus: isPlusActive(plusUntil, at),
			state,
		}) + ads
	);
}

/** Seconds kept under a budget (never negative). */
export const capSeconds = (seconds: number, budget: number): number =>
	Math.max(0, Math.min(seconds, Math.floor(budget)));

/** Extra XP of Auto seed (#1691) on top of `timeXp` of Time Played XP. */
async function autoSeedXpOf(
	ctx: EventCtx,
	timeXp: number,
	usedToday: number
): Promise<number> {
	if (!(ctx.userId && timeXp > 0)) {
		return 0;
	}
	const rate = await autoSeedXpRate(ctx.userId, ctx.server._id, ctx.receivedAt);
	const xp = rate ? seedXp(timeXp, rate.percent, usedToday, rate.rules) : 0;
	if (rate && xp > 0) {
		logEvent("info", {
			action: "economy.auto_seed.xp",
			percent: rate.percent,
			server: String(ctx.server._id),
			xp,
		});
	}
	return xp;
}

/** What one report earned, before any boost. */
interface Earned {
	adsSeenAt: number | undefined;
	/** Extra XP of Auto seed (#1691), no boosts on top. */
	autoSeedXp: number;
	gemDrops: number;
	luckyDrops: number;
	/** Base "Time Played" XP, after the daily cap (#199). */
	timeXp: number;
}

async function payPlaytime(ctx: EventCtx, earned: Earned): Promise<void> {
	const { autoSeedXp, gemDrops, luckyDrops, timeXp } = earned;
	const rewards: Reward[] = [];
	if (gemDrops > 0) {
		rewards.push({
			amount: gemDrops * (await gemsOfOneDrop(ctx, earned.adsSeenAt)),
			kind: "gems",
		});
	}
	if (luckyDrops > 0) {
		const local = localTime(ctx.occurredAt, ctx.server.region);
		rewards.push({
			amount: luckyDrops * luckyPerCoin(local),
			kind: "luckycoins",
		});
	}
	if (timeXp > 0) {
		rewards.push({
			baseMilliXp: timeXp * 1000,
			kind: "xp",
			reason: "timePlayed",
		});
	}
	if (autoSeedXp > 0) {
		rewards.push({
			baseMilliXp: autoSeedXp * 1000,
			kind: "xp",
			reason: "autoSeed",
		});
	}
	if (ctx.userId && rewards.length > 0) {
		await ctx.rewards.grant(ctx.userId, rewards, { reason: "playtime" });
	}
}

/**
 * Convert the team seconds of one `playtime:*` flush of the event's player
 * into gems, lucky coins and boosted "Time Played" XP (AFK seconds count in
 * full, #799): count them in the player's state, and return what pays them.
 * Idempotent through the event id (it runs inside the `counters.delta`
 * transaction).
 */
export async function applyPlaytimeRewards(
	ctx: EventCtx,
	{ state, total, window }: PlaytimeCount
): Promise<PlaytimePay | undefined> {
	const played = Math.max(0, Math.floor(total));
	if (!(ctx.steamId && ctx.userId && played > 0)) {
		return;
	}
	const seconds = capSeconds(played, verifiedWindowSeconds(ctx, window));
	const { accrual: acc } = await state.load();
	const day = utcDayKey(ctx.receivedAt);
	const today: PlayerAccrual = acc.econDay === day ? acc : {};
	const usedToday = today.econSeconds ?? 0;
	const credited = capSeconds(
		seconds,
		LIMITS.maxPlaytimeSecondsPerDay - usedToday
	);
	if (credited <= 0) {
		return;
	}

	const gem = divide((acc.gemSec ?? 0) + credited, TIME_RATES.gemSeconds);
	const lucky = divide((acc.luckySec ?? 0) + credited, TIME_RATES.luckySeconds);
	const xp = divide(
		(acc.xpSec ?? 0) + (acc.afkXpSec ?? 0) + credited,
		TIME_RATES.timeXpSeconds
	);
	// Legacy `g_bIsDev()`: no XP on dev servers (gems and coins still drop).
	const earnedXp =
		ctx.server.trust === "dev" ? 0 : xp.drops * TIME_RATES.timeXpBase;
	const xpUsedToday = today.timeXpToday ?? 0;
	const timeXp = timeXpAllowed(earnedXp, xpUsedToday);
	const seedUsedToday = today.autoSeedXpToday ?? 0;
	const autoSeedXp = await autoSeedXpOf(ctx, timeXp, seedUsedToday);

	state.setAccrual({
		autoSeedXpToday: seedUsedToday + autoSeedXp,
		econDay: day,
		econSeconds: usedToday + credited,
		gemSec: gem.rest,
		luckySec: lucky.rest,
		timeXpToday: xpUsedToday + timeXp,
		xpSec: xp.rest,
	});
	state.unsetAccrual("afkXpSec");
	return () =>
		payPlaytime(ctx, {
			adsSeenAt: acc.adsSeenAt,
			autoSeedXp,
			gemDrops: gem.drops,
			luckyDrops: lucky.drops,
			timeXp,
		});
}
