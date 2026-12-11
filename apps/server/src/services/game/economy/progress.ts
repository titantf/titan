// Hot counters of the economy domain (ARCHITECTURE.md §6):
// - `xp:<reason>[:afk|:afkVictim]` → base milli-XP granted through the reward
//   kernel (boosts and level-ups server-side; legacy `Client_AddXP`); the AFK
//   modifiers keep `AFK_RULES.keepPct` / `victimKeepPct` of the base;
// - `stat:<key>` → `Profile.stats.<key>` (legacy `Client_UpdateCGX` columns),
//   lucky coins for rounds won, the MOTD ads flag for gem drops.
// The foundation already clamped every delta to its plausibility cap and
// rejected unknown XP reasons before these handlers run.
import { GamePlayerStateModel, ProfileModel } from "@hype/db";
import type { StatKey, XpModifier } from "@hype/game-contract";
import {
	catalogue,
	STAT_KEYS,
	XP_MODIFIERS,
	xpKeepPct,
} from "@hype/game-contract";

import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
} from "../core/registry";
import type { Reward } from "../core/rewards";
import { luckyPerCoin } from "./boosts";
import { localTime } from "./clock";

const isXpModifier = (value: string): value is XpModifier =>
	(XP_MODIFIERS as readonly string[]).includes(value);

/**
 * Base milli-XP kept for an award under the AFK rules (`AFK_RULES`): an AFK
 * earner keeps `keepPct`, a kill or assist on an AFK human keeps
 * `victimKeepPct` (0). Rounded down, never negative.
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
	if (clampedRounds > 0) {
		ctx.audit({ clamped: true, roundsWonClamped: clampedRounds });
	}
	if (Object.keys(inc).length > 0) {
		const after = await ProfileModel.findOneAndUpdate(
			{ userId },
			{ $inc: inc },
			{
				projection: { stats: 1 },
				returnDocument: "after",
				session: ctx.session,
			}
		).lean<{ stats?: Record<string, number> }>();
		for (const path of Object.keys(inc)) {
			const key = path.slice("stats.".length);
			ctx.hot(steamId, path, after?.stats?.[key] ?? 0);
		}
	}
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
	}
	return { ignored };
}
