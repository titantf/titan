// Per-play rewards of the arcade games (titantf/titan#989), inside the play's
// own transaction: career XP through the game reward kernel (so it also counts
// as season XP, takes the XP boosts, raises levels with their rewards and
// fills the profile activity graph), and a little battle-pass XP.
//
// Anti-abuse: the caller pays only after its own server-side rule accepted
// the play (a harvest that removed the crop, a spin that spent its bet, a
// replay-checked climb, an opened chest), the amounts come from
// ARCADE_PLAY_RULES (never from the client), and each game has a daily XP cap
// counted on the player's `daily` totals (UTC day, the same document and
// day the game counters use), read and raised in the same transaction.
// A website play also collects the "Play the Arcade" daily task (5 gems once
// per 24 hours, progression/dailies.ts), with its own atomic cooldown.
// Skill plays also count toward contract and Campaign arcade tasks
// (./arcade-tasks.ts), XP cap or not.
import {
	ARCADE_PLAY_BATTLEPASS,
	ARCADE_PLAY_RULES,
	type ArcadePlayAction,
	type ArcadePlayGame,
	type ArcadePlayReward,
} from "@hype/contracts/arcade-play";
import { GamePlayerStateModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { utcDay } from "../game/core/counters";
import type { EventCtx } from "../game/core/registry";
import { hasRewardHandler, type Reward } from "../game/core/rewards";
import { siteCtxIn } from "../game/core/site-ctx";
import { awardDailyTask, DailyError } from "../progression/dailies";
import { countArcadeTasks } from "./arcade-tasks";

type Session = mongoose.ClientSession;

export interface ArcadePlay<G extends ArcadePlayGame = ArcadePlayGame> {
	action: ArcadePlayAction<G>;
	/** Smissmas Sleigh Run: the sleigh reached the tree (arcade tasks). */
	finished?: boolean;
	game: G;
	/** Fort Fortune build: landmarks it finished (arcade tasks). */
	landmarks?: number;
	/** The document the play is about (ledger ref of the grant). */
	ref: { id: mongoose.Types.ObjectId | string; type: string };
	/** Smissmas Sleigh Run: the score of the run (arcade tasks). */
	score?: number;
	/** How many of the action (floors climbed, chests opened); default 1. */
	units?: number;
}

export interface ArcadePlayOptions {
	/**
	 * The moment the play counts at in campaigns, when that is not `now`: a run
	 * that was started in time and ends after its campaign did. XP and the daily
	 * limits always go by `now`.
	 */
	countsAt?: Date;
	/** The game event the play came in on (in-game farm); else the website. */
	event?: EventCtx;
	now: Date;
	session: Session;
}

const xpKey = (game: ArcadePlayGame) => `arcade:xp:${game}`;
const BP_KEY = "arcade:bp";

/** Ledger reason family `site:arcade.*` / `game:arcade.*` (packages/contracts/src/ledger.ts). */
const arcadeReason = (game: string, action: string) =>
	`arcade.${game}.${action}`;

/** Base XP of one play before the daily cap. */
export function arcadePlayBaseXp(play: ArcadePlay): number {
	const rule = ARCADE_PLAY_RULES[play.game];
	const per = (rule.actions as Record<string, number>)[play.action] ?? 0;
	const units = Math.max(0, Math.floor(play.units ?? 1));
	const xp = per * units;
	return "maxRun" in rule ? Math.min(rule.maxRun, xp) : xp;
}

async function loadTotals(steamId: string, day: string, session: Session) {
	const state = await GamePlayerStateModel.findOne(
		{ steamId },
		{ daily: 1 },
		{ session }
	).lean<{ daily?: { day?: string; totals?: Record<string, number> } }>();
	return state?.daily?.day === day ? { ...(state.daily.totals ?? {}) } : {};
}

/**
 * Gems of the "Play the Arcade" daily task: paid by the first website play of
 * its 24 hours, 0 after that (the task's own conditional update is the gate,
 * so parallel plays pay it once). In-game plays leave it to the website.
 */
async function arcadeDailyGems(
	userId: mongoose.Types.ObjectId,
	options: ArcadePlayOptions
): Promise<number> {
	if (options.event) {
		return 0;
	}
	try {
		const claim = await awardDailyTask(userId, "arcade", {
			now: options.now,
			session: options.session,
		});
		return claim.gems;
	} catch (error) {
		if (error instanceof DailyError) {
			return 0;
		}
		throw error;
	}
}

async function ownerOf(
	userId: mongoose.Types.ObjectId,
	options: ArcadePlayOptions,
	play: ArcadePlay
): Promise<{ ctx: EventCtx; steamId: string } | null> {
	if (options.event?.steamId) {
		return { ctx: options.event, steamId: options.event.steamId };
	}
	const ctx = await siteCtxIn(
		{
			ledgerRef: {
				id: new mongoose.Types.ObjectId(String(play.ref.id)),
				type: play.ref.type,
			},
			now: options.now,
			type: `site.arcade.${play.game}.${play.action}`,
			userId,
		},
		options.session
	);
	return ctx?.steamId ? { ctx, steamId: ctx.steamId } : null;
}

/**
 * Pays one validated play. Null when the user has no game profile (nothing
 * to pay into); a reward with `xp: 0` and `capped: true` at the daily cap.
 */
export async function grantArcadePlay(
	userIdLike: mongoose.Types.ObjectId | string,
	play: ArcadePlay,
	options: ArcadePlayOptions
): Promise<ArcadePlayReward | null> {
	const userId = new mongoose.Types.ObjectId(String(userIdLike));
	const base = arcadePlayBaseXp(play);
	const cap = ARCADE_PLAY_RULES[play.game].dailyXp;
	const owner = await ownerOf(userId, options, play);
	if (!owner) {
		return null;
	}
	const day = utcDay(options.now);
	const totals = await loadTotals(owner.steamId, day, options.session);
	const before = totals[xpKey(play.game)] ?? 0;
	const xp = Math.max(0, Math.min(base, cap - before));
	const bpBefore = totals[BP_KEY] ?? 0;
	// Battle-pass XP needs the quests-law handler (always registered by the
	// game routes in the server; a test that loads only one game may not).
	const bp =
		xp > 0 && hasRewardHandler("battlepassXp")
			? Math.max(
					0,
					Math.min(
						ARCADE_PLAY_BATTLEPASS.perPlay,
						ARCADE_PLAY_BATTLEPASS.dailyMax - bpBefore
					)
				)
			: 0;
	const reward: ArcadePlayReward = {
		action: play.action,
		battlepassXp: 0,
		capped: xp < base,
		dailyGems: await arcadeDailyGems(userId, options),
		game: play.game,
		levelUps: [],
		xp: 0,
		xpCap: cap,
		xpToday: before + xp,
	};
	if (xp === 0) {
		await countArcadeTasks(owner.ctx, play, options.countsAt);
		return reward;
	}
	totals[xpKey(play.game)] = before + xp;
	if (bp > 0) {
		totals[BP_KEY] = bpBefore + bp;
	}
	await GamePlayerStateModel.updateOne(
		{ steamId: owner.steamId },
		{
			$set: { daily: { day, totals }, userId },
			$setOnInsert: { steamId: owner.steamId },
		},
		{ session: options.session, upsert: true }
	);
	const rewards: Reward[] = [
		{ baseMilliXp: xp * 1000, kind: "xp", reason: "arcade" },
	];
	if (bp > 0) {
		rewards.push({ amount: bp, kind: "battlepassXp" });
	}
	const summary = await owner.ctx.rewards.grant(userId, rewards, {
		reason: arcadeReason(play.game, play.action),
	});
	const applied = summary.extra.some(
		(e) =>
			e.kind === "battlepassXp" &&
			(e.result as { applied?: boolean } | null)?.applied === true
	);
	// After the XP: both raise the same `daily` totals document.
	await countArcadeTasks(owner.ctx, play, options.countsAt);
	return {
		...reward,
		battlepassXp: applied ? bp : 0,
		levelUps: summary.levelUps,
		xp: summary.xp,
	};
}

/**
 * Chests opened on the website (each in its own transaction, already
 * committed): their play XP in one more transaction. Null when none opened.
 */
export async function payChestOpens(
	userId: mongoose.Types.ObjectId | string,
	opened: number,
	now: Date = new Date()
): Promise<ArcadePlayReward | null> {
	if (opened < 1) {
		return null;
	}
	return await withTransaction((session) =>
		grantArcadePlay(
			userId,
			{
				action: "open",
				game: "chests",
				ref: { id: new mongoose.Types.ObjectId(), type: "ChestOpen" },
				units: opened,
			},
			{ now, session }
		)
	);
}
