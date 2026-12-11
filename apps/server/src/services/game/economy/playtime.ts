// Time-based rewards derived from `playtime:*` seconds (ARCHITECTURE.md §6.1).
// Replaces the legacy per-client timers (`Timer_DropGems` 180 s,
// `Timer_LuckyCoin` 60 s, `Timer_XP` 85 XP / 300 s) and revision 1's
// `economy.tick`.
//
// The `playtime` counter prefix belongs to players-chat. Economy subscribes
// through its `onPlaytime` listener (see ./index.ts), which runs inside the same
// `counters.delta` transaction with the clamped seconds of the flush. The
// plugin adds `playtime:afk` IN ADDITION to the team key while the idle
// detector flags the player (a subset of the team seconds). The active seconds
// (`total - afk`) earn gems, lucky coins and "Time Played" XP; the AFK seconds
// earn only `AFK_RULES.keepPct` of the Time Played XP (no gems, no coins).
//
// Bounds: the seconds must fit inside the session's verified window
// (`GamePresence.startedAt` .. the event's `to`, plus one 10 s tick of slack),
// and at most 24 h of seconds earn rewards per player and wall-clock (UTC) day
// across all servers. Fractional progress carries over in
// `GamePlayerState.accrual` (gemSec, luckySec, xpSec, afkXpSec).
import { GamePlayerStateModel, GamePresenceModel } from "@hype/db";
import { AFK_RULES, LIMITS } from "@hype/game-contract";
import { isPlusActive } from "../../core/badges";

import type { EventCtx } from "../core/registry";
import type { Reward } from "../core/rewards";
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

export interface PlaytimeRewardSummary {
	/** AFK seconds (part of `creditedSeconds`) that earned the AFK share of time XP. */
	afkSeconds: number;
	/** Seconds that earned rewards after the window and daily caps (active + AFK). */
	creditedSeconds: number;
	gems: number;
	luckycoins: number;
	/** Base milli-XP (before boosts) of the "Time Played" awards, AFK share included. */
	timeMilliXpBase: number;
}

/** Playtime seconds of one flush: `active` = team seconds minus `afk`. */
export interface PlaytimeInput {
	active: number;
	afk: number;
}

interface Accrual {
	adsSeenAt?: number;
	afkXpSec?: number;
	econDay?: string;
	econSeconds?: number;
	gemSec?: number;
	luckySec?: number;
	xpSec?: number;
}

async function verifiedWindowSeconds(
	ctx: EventCtx,
	window: { from: Date; to: Date }
): Promise<number> {
	if (!ctx.sessionId) {
		return 0;
	}
	const presence = await GamePresenceModel.findOne(
		{ installId: ctx.install.installId, sessionId: ctx.sessionId },
		{ startedAt: 1 },
		{ session: ctx.session }
	).lean();
	if (!presence) {
		return 0;
	}
	const start = Math.max(window.from.getTime(), presence.startedAt.getTime());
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

/** Split a seconds budget: active seconds first, then AFK seconds. */
export function splitBudget(
	input: PlaytimeInput,
	budget: number
): PlaytimeInput {
	const left = Math.max(0, Math.floor(budget));
	const active = Math.min(input.active, left);
	return { active, afk: Math.min(input.afk, left - active) };
}

/**
 * Convert the team seconds of one `playtime:*` flush of the event's player
 * into gems, lucky coins and boosted "Time Played" XP. Active seconds earn
 * everything; AFK seconds earn `AFK_RULES.keepPct` of the time XP only.
 * Idempotent through the event id (it runs inside the `counters.delta`
 * transaction).
 */
export async function applyPlaytimeRewards(
	ctx: EventCtx,
	input: PlaytimeInput,
	window: { from: Date; to: Date }
): Promise<PlaytimeRewardSummary> {
	const summary: PlaytimeRewardSummary = {
		afkSeconds: 0,
		creditedSeconds: 0,
		gems: 0,
		luckycoins: 0,
		timeMilliXpBase: 0,
	};
	const { steamId, userId } = ctx;
	if (!(steamId && userId)) {
		return summary;
	}
	let seconds: PlaytimeInput = {
		active: Math.max(0, Math.floor(input.active)),
		afk: Math.max(0, Math.floor(input.afk)),
	};
	if (seconds.active + seconds.afk <= 0) {
		return summary;
	}
	seconds = splitBudget(seconds, await verifiedWindowSeconds(ctx, window));

	const state = await GamePlayerStateModel.findOne(
		{ steamId },
		{ accrual: 1 },
		{ session: ctx.session }
	).lean<{ accrual?: Accrual }>();
	const acc = state?.accrual ?? {};
	const day = utcDayKey(ctx.receivedAt);
	const usedToday = acc.econDay === day ? (acc.econSeconds ?? 0) : 0;
	seconds = splitBudget(seconds, LIMITS.maxPlaytimeSecondsPerDay - usedToday);
	const credited = seconds.active + seconds.afk;
	if (credited <= 0) {
		return summary;
	}

	const gem = divide((acc.gemSec ?? 0) + seconds.active, TIME_RATES.gemSeconds);
	const lucky = divide(
		(acc.luckySec ?? 0) + seconds.active,
		TIME_RATES.luckySeconds
	);
	const xp = divide(
		(acc.xpSec ?? 0) + seconds.active,
		TIME_RATES.timeXpSeconds
	);
	const afkXp = divide(
		(acc.afkXpSec ?? 0) + seconds.afk,
		TIME_RATES.timeXpSeconds
	);

	await GamePlayerStateModel.updateOne(
		{ steamId },
		{
			$set: {
				"accrual.afkXpSec": afkXp.rest,
				"accrual.econDay": day,
				"accrual.econSeconds": usedToday + credited,
				"accrual.gemSec": gem.rest,
				"accrual.luckySec": lucky.rest,
				"accrual.xpSec": xp.rest,
				userId,
			},
			$setOnInsert: { steamId },
		},
		{ session: ctx.session, upsert: true }
	);

	const local = localTime(ctx.occurredAt, ctx.server.region);
	const rewards: Reward[] = [];
	if (gem.drops > 0) {
		summary.gems = gem.drops * (await gemsOfOneDrop(ctx, acc.adsSeenAt));
		rewards.push({ amount: summary.gems, kind: "gems" });
	}
	if (lucky.drops > 0) {
		summary.luckycoins = lucky.drops * luckyPerCoin(local);
		rewards.push({ amount: summary.luckycoins, kind: "luckycoins" });
	}
	const perDropMilli = TIME_RATES.timeXpBase * 1000;
	const timeMilli =
		xp.drops * perDropMilli +
		Math.floor((afkXp.drops * perDropMilli * AFK_RULES.keepPct) / 100);
	// Legacy `g_bIsDev()`: no XP on dev servers (gems and coins still drop).
	if (timeMilli > 0 && ctx.server.trust !== "dev") {
		summary.timeMilliXpBase = timeMilli;
		rewards.push({
			baseMilliXp: timeMilli,
			kind: "xp",
			reason: "timePlayed",
		});
	}
	if (rewards.length > 0) {
		await ctx.rewards.grant(userId, rewards, { reason: "playtime" });
	}
	summary.afkSeconds = seconds.afk;
	summary.creditedSeconds = credited;
	return summary;
}
