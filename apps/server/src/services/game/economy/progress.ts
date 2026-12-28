// Hot counters of the economy domain (ARCHITECTURE.md §6):
// - `xp:<reason>[:afk|:afkVictim]` → base milli-XP granted through the reward
//   kernel (boosts and level-ups server-side; legacy `Client_AddXP`);
//   `:afkVictim` keeps `AFK_RULES.victimKeepPct` (0), `:afk` keeps 100 %;
// - `stat:<key>` → `Profile.stats.<key>` (legacy `Client_UpdateCGX` columns),
//   lucky coins for rounds won, the MOTD ads flag for gem drops;
// - `amount:<key>` → `Profile.stats.<key>` for whole amounts (damage, healing,
//   damage taken, MvM credits).
// Both also add to the player's stats of the running season (#472,
// `SeasonPlayer.stats`), except on `dev` servers. `stat:kills` also counts for
// the battle streak (#151, players-chat).
// The foundation already clamped every delta to its plausibility cap and
// rejected unknown XP reasons before these handlers run.
import {
	GamePlayerStateModel,
	ProfileModel,
	SEASON_STAT_KEYS,
	type SeasonStatKey,
} from "@hype/db";
import {
	AMOUNT_KEYS,
	catalogue,
	STAT_KEYS,
	type StatKey,
	XP_MODIFIERS,
	type XpModifier,
	xpKeepPct,
} from "@hype/game-contract";

import { type TierStep, tierStepsSoon } from "../../achievements/sync-soon";
import { earnFromEvent } from "../../coloured-gems/earn";
import { addSeasonStats, seasonXpTime } from "../../progression/seasons/xp";
import { shareAchievements } from "../../social/moment-events";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
} from "../core/registry";
import type { Reward } from "../core/rewards";
import { countBattleKills } from "../players-chat/battle-streak";
import { luckyPerCoin, serverBoostState } from "./boosts";
import { localTime } from "./clock";
import { countItemKills } from "./item-play";

const isXpModifier = (value: string): value is XpModifier =>
	(XP_MODIFIERS as readonly string[]).includes(value);

/**
 * Base milli-XP kept for an award under the AFK rules (`AFK_RULES`): a kill
 * or assist on an AFK human keeps `victimKeepPct` (0); everything else keeps
 * 100 %, an AFK earner included. Rounded down, never negative.
 */
export function keptMilliXp(
	delta: number,
	modifier: XpModifier | undefined
): number {
	return Math.max(0, Math.floor((delta * xpKeepPct(modifier)) / 100));
}

export async function applyXpCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[]
): Promise<{ ignored?: string[] }> {
	const ignored: string[] = [];
	const { userId } = ctx;
	// Legacy `g_bIsDev()`: no XP on dev servers.
	if (!userId || ctx.server.trust === "dev") {
		return { ignored: entries.map((e) => e.key) };
	}
	const rewards: Reward[] = [];
	for (const e of entries) {
		const [reason = "", modifier, ...rest] = e.parts;
		const valid =
			catalogue.xpReasons.has(reason) &&
			rest.length === 0 &&
			(modifier === undefined || isXpModifier(modifier));
		if (!valid) {
			ignored.push(e.key);
			continue;
		}
		const base = keptMilliXp(e.delta, modifier as XpModifier | undefined);
		if (base > 0) {
			rewards.push({ baseMilliXp: base, kind: "xp", reason });
		}
	}
	if (rewards.length > 0) {
		await ctx.rewards.grant(userId, rewards, { reason: "xp" });
	}
	await countItemKills(ctx, entries);
	return { ignored };
}

const PROFILE_STATS = new Set<StatKey>(
	STAT_KEYS.filter((k) => k !== "adSeconds")
);

/** The gem ads bonus stays on this long after the last `stat:adSeconds` report. */
export const ADS_FRESH_MS = 10 * 60 * 1000;

/** Rounds won per minute of counter window (+ burst): `stat:roundsWon` mints lucky coins. */
const ROUNDS_PER_MINUTE = 2;
const ROUNDS_BURST = 2;

/** Rounds a counter window can plausibly contain (tighter than the shared `stat` cap). */
export function roundsWonAllowed(window: { from: Date; to: Date }): number {
	const minutes =
		Math.max(0, window.to.getTime() - window.from.getTime()) / 60_000;
	return ROUNDS_BURST + Math.floor(minutes * ROUNDS_PER_MINUTE);
}

interface CollectedStats {
	ads: number;
	clampedRounds: number;
	ignored: string[];
	inc: Record<string, number>;
	roundsWon: number;
}

/** Split `stat:*` entries into Profile.stats increments, the ads flag and rounds won (clamped). */
export function collectStats(
	entries: readonly CounterEntryInput[],
	window: CounterWindow
): CollectedStats {
	const out: CollectedStats = {
		ads: 0,
		clampedRounds: 0,
		ignored: [],
		inc: {},
		roundsWon: 0,
	};
	const roundsCap = roundsWonAllowed(window);
	for (const e of entries) {
		const [key = "", ...rest] = e.parts;
		const known =
			rest.length === 0 && (STAT_KEYS as readonly string[]).includes(key);
		if (!known) {
			out.ignored.push(e.key);
		} else if (key === "adSeconds") {
			out.ads += e.delta;
		} else if (PROFILE_STATS.has(key as StatKey)) {
			let { delta } = e;
			if (key === "roundsWon") {
				delta = Math.max(0, Math.min(delta, roundsCap - out.roundsWon));
				// One burst per session, not per event (lucky coins are minted from it).
				if (window.allow) {
					delta = window.allow(
						"lucky:roundsWon",
						delta,
						ROUNDS_PER_MINUTE,
						ROUNDS_BURST
					);
				}
				out.clampedRounds += e.delta - delta;
				out.roundsWon += delta;
			}
			if (delta > 0) {
				out.inc[`stats.${key}`] = (out.inc[`stats.${key}`] ?? 0) + delta;
			}
		}
	}
	return out;
}

export async function applyStatCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	window: CounterWindow
): Promise<{ ignored?: string[] }> {
	const { steamId, userId } = ctx;
	if (!(steamId && userId)) {
		return { ignored: entries.map((e) => e.key) };
	}
	const { ads, clampedRounds, ignored, inc, roundsWon } = collectStats(
		entries,
		window
	);
	// The amounts of the same report, in the same write (applyAmountCounters).
	const amounts = collectAmounts(window.entriesOf?.("amount") ?? []).inc;
	if (clampedRounds > 0) {
		ctx.audit({ clamped: true, roundsWonClamped: clampedRounds });
	}
	await addStats(ctx, { ...inc, ...amounts });
	await countBattleKills(ctx, {
		kills: inc["stats.kills"],
		robots: inc["stats.robotKills"],
	});
	if (ads > 0) {
		await GamePlayerStateModel.updateOne(
			{ steamId },
			{
				$set: { "accrual.adsSeenAt": ctx.occurredAt.getTime(), userId },
				$setOnInsert: { steamId },
			},
			{ session: ctx.session, upsert: true }
		);
	}
	if (roundsWon > 0) {
		// Legacy `Client_AddLuckyCoin(iClient, 1)` per round won (+1 on Mondays).
		const perCoin = luckyPerCoin(localTime(ctx.occurredAt, ctx.server.region));
		await ctx.rewards.grant(
			userId,
			[{ amount: roundsWon * perCoin, kind: "luckycoins" }],
			{ reason: "roundWon" }
		);
		// Blue gems are for player against player games, not MvM (#184).
		if (!(await serverBoostState(ctx.server, ctx.occurredAt)).isMvM) {
			await earnFromEvent(ctx, userId, "roundWon", { times: roundsWon });
		}
	}
	return { ignored };
}

const SEASON_STATS = new Set<string>(SEASON_STAT_KEYS);

/** `Profile.stats` increments (`stats.<key>`) that are also season stats. */
export function seasonStatsOf(
	inc: Readonly<Record<string, number>>
): Partial<Record<SeasonStatKey, number>> {
	const out: Partial<Record<SeasonStatKey, number>> = {};
	for (const [path, value] of Object.entries(inc)) {
		const key = path.slice("stats.".length);
		if (SEASON_STATS.has(key)) {
			out[key as SeasonStatKey] = value;
		}
	}
	return out;
}

/** The achievement (`@hype/contracts/achievements`) a stat counts for. */
const STAT_ACHIEVEMENTS: Readonly<Record<string, string>> = {
	kills: "body-count",
	robotAssists: "spare-parts",
	robotKills: "scrap-dealer",
	roundsWon: "last-team-standing",
};

/** Add `stats.<key>` increments to the profile (hot paths) and the running season. */
async function addStats(
	ctx: EventCtx,
	inc: Record<string, number>
): Promise<void> {
	const { steamId, userId } = ctx;
	if (!(steamId && userId) || Object.keys(inc).length === 0) {
		return;
	}
	const after = await ProfileModel.findOneAndUpdate(
		{ userId },
		{ $inc: inc },
		{
			projection: { stats: 1 },
			returnDocument: "after",
			session: ctx.session,
		}
	).lean<{ stats?: Record<string, number> }>();
	const steps: TierStep[] = [];
	for (const [path, added] of Object.entries(inc)) {
		const key = path.slice("stats.".length);
		const now = after?.stats?.[key] ?? 0;
		ctx.hot(steamId, path, now);
		const achievement = STAT_ACHIEVEMENTS[key];
		if (achievement) {
			steps.push({ achievement, after: now, before: now - added });
		}
	}
	tierStepsSoon(userId, steps, ctx.session);
	if (ctx.server.trust !== "dev") {
		await addSeasonStats({
			inc: seasonStatsOf(inc),
			// The same rule as the season XP: a finished season does not change.
			now: seasonXpTime(ctx.occurredAt, ctx.receivedAt),
			session: ctx.session,
			steamId,
			userId,
		});
		await shareAchievements(
			userId,
			after?.stats ?? {},
			Object.fromEntries(
				Object.entries(inc).map(([path, added]) => [
					path.slice("stats.".length),
					added,
				])
			),
			{ now: ctx.occurredAt, session: ctx.session }
		);
	}
}

/** Split `amount:*` entries into `stats.<key>` increments (unknown keys ignored). */
export function collectAmounts(entries: readonly CounterEntryInput[]): {
	ignored: string[];
	inc: Record<string, number>;
} {
	const ignored: string[] = [];
	const inc: Record<string, number> = {};
	for (const e of entries) {
		const [key = "", ...rest] = e.parts;
		const known =
			rest.length === 0 && (AMOUNT_KEYS as readonly string[]).includes(key);
		if (!known) {
			ignored.push(e.key);
		} else if (e.delta > 0) {
			inc[`stats.${key}`] = (inc[`stats.${key}`] ?? 0) + Math.floor(e.delta);
		}
	}
	return { ignored, inc };
}

/** Left to `applyStatCounters` when the report also has `stat:*` entries. */
export async function applyAmountCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	window: CounterWindow
): Promise<{ ignored?: string[] }> {
	if (!(ctx.steamId && ctx.userId)) {
		return { ignored: entries.map((e) => e.key) };
	}
	const { ignored, inc } = collectAmounts(entries);
	if (!window.entriesOf?.("stat").length) {
		await addStats(ctx, inc);
	}
	return { ignored };
}

/** Season `timePlayed`: the seconds the player spent on red or blu (#472). */
export async function addSeasonPlaytime(
	ctx: EventCtx,
	team: { blu: number; red: number }
): Promise<void> {
	const { steamId, userId } = ctx;
	const seconds = Math.floor(team.red + team.blu);
	if (!(steamId && userId) || seconds <= 0 || ctx.server.trust === "dev") {
		return;
	}
	await addSeasonStats({
		inc: { timePlayed: seconds },
		now: seasonXpTime(ctx.occurredAt, ctx.receivedAt),
		session: ctx.session,
		steamId,
		userId,
	});
}
