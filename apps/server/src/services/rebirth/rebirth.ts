// Rebirth (#675): read the status and confirm one. A confirm is one
// transaction: the profile's `rebirth`, the history row, the Legendary chests
// and the chat line land together or not at all. Lifetime XP, the wallet and
// the inventory are never lowered.
//
// Safe to repeat: the request names the rebirth count the player saw. Only one
// confirm can start from a count (conditional update, and the unique index of
// the history), and a repeat answers with that confirm's result. The player
// says how many (#4587): never more than asked, and more than the XP pays for
// is refused as a whole.
//
// The game hears of it within seconds: a confirm in game (`economy.rebirth`)
// answers with the `profile.*` hot values and the `economy.rebirth` notice; a
// confirm on the website queues the same for the server the player is on
// (game/core/player-push.ts).
import {
	REBIRTH_CHEST_TIER,
	REBIRTH_HISTORY_MAX,
	type RebirthInput,
	type RebirthRecord,
	type RebirthResult,
	type RebirthStatus,
	rebirthBoost,
} from "@hype/contracts/rebirth";
import { rebirthPerks } from "@hype/contracts/rebirth-perks";
import {
	mongoose,
	ProfileModel,
	type RebirthDoc,
	RebirthModel,
} from "@hype/db";
import {
	ECONOMY_REBIRTH_NOTICE,
	type RebirthResult as GameRebirthResult,
	type RebirthNotice,
} from "@hype/game-contract";

import { calculateLevel } from "../core/level";
import {
	SHOWN_LEVEL_FIELDS,
	type ShownLevelSource,
	shownLevel,
	shownXp,
} from "../core/shown-level";
import { queuePlayerPush } from "../game/core/player-push";
import { profileLevelHot, rebirthBoostPct } from "../game/core/profile-level";
import type { EventCtx } from "../game/core/registry";
import { runSiteAction } from "../game/core/site-ctx";
import { shareRebirth } from "../social/moment-events";
import { nextRebirth, planRebirth, rebirthBadges } from "./plan";

const toRecord = (row: RebirthDoc): RebirthRecord => ({
	at: row.at.toISOString(),
	boost: row.boost,
	chests: row.chests,
	from: row.from,
	levelAfter: row.levelAfter,
	levelBefore: row.levelBefore,
	spentXp: row.spentXp,
	to: row.to,
});

/** Everything the rebirth page shows about one player. */
export async function rebirthStatus(userId: string): Promise<RebirthStatus> {
	const [profile, rows] = await Promise.all([
		ProfileModel.findOne(
			{ userId },
			SHOWN_LEVEL_FIELDS
		).lean<ShownLevelSource>(),
		RebirthModel.find({ userId }).sort({ from: -1 }).lean<RebirthDoc[]>(),
	]);
	const count = profile?.rebirth?.count ?? 0;
	const xp = shownXp(profile);
	return {
		badges: rebirthBadges(rows),
		boost: rebirthBoost(count),
		count,
		history: rows.slice(0, REBIRTH_HISTORY_MAX).map(toRecord),
		level: shownLevel(profile).level,
		lifetimeLevel: calculateLevel(profile?.score ?? 0),
		lifetimeXp: profile?.score ?? 0,
		next: nextRebirth(count),
		perks: rebirthPerks(count),
		plan: planRebirth(count, xp),
		xp,
	};
}

/** The credit bonus from R5 (#756), as a multiple: 1.2 for +20%. */
const creditBoost = (count: number): { credits?: number } => {
	const pct = rebirthPerks(count).creditPct;
	return pct > 0 ? { credits: (100 + pct) / 100 } : {};
};

/** What the game shows of a confirm (`economy.rebirth` notice). */
const rebirthNotice = (record: RebirthRecord): RebirthNotice => ({
	chests: record.chests,
	count: record.to,
	fromLevel: record.levelBefore,
	level: record.levelAfter,
	multiplierPct: rebirthBoostPct(record.to),
});

/**
 * The new `profile.*` values and the notice, for the game server the player
 * is on: in the batch answer of an in-game confirm, else queued for the next
 * revs answer of that server.
 */
async function tellGame(
	ctx: EventCtx,
	record: RebirthRecord,
	after: ShownLevelSource
): Promise<void> {
	const steamId = ctx.profile?.steamId;
	if (!steamId) {
		return;
	}
	const hot = profileLevelHot(after);
	const notice = { data: rebirthNotice(record), kind: ECONOMY_REBIRTH_NOTICE };
	if (ctx.origin === "site") {
		await queuePlayerPush({ hot, notice, steamId }, ctx.session);
		return;
	}
	for (const [path, value] of hot) {
		ctx.hot(steamId, path, value);
	}
	ctx.notice(steamId, notice.kind, notice.data);
}

/** The confirm itself, inside the transaction of a site action or game event. */
async function applyRebirth(
	ctx: EventCtx,
	{ count: times = 1, from }: RebirthInput,
	rowId: mongoose.Types.ObjectId
): Promise<RebirthRecord> {
	const { profile, session, userId } = ctx;
	if (!(profile && userId)) {
		return ctx.reject("PROFILE_NOT_FOUND");
	}
	const count = profile.rebirth?.count ?? 0;
	if (count !== from) {
		const done = await RebirthModel.findOne({ from, userId }, null, {
			session,
		}).lean<RebirthDoc>();
		return done
			? toRecord(done)
			: ctx.reject(
					"REBIRTH_CHANGED",
					"Your rebirths changed since you opened this. Reload and try again."
				);
	}
	const { level } = shownLevel(profile);
	const plan = planRebirth(count, shownXp(profile), times);
	if (!plan) {
		return ctx.reject(
			"LEVEL_TOO_LOW",
			`Rebirth ${count + 1} needs level ${nextRebirth(count).level}. You are level ${level}.`
		);
	}
	if (plan.chests < times) {
		return ctx.reject(
			"REBIRTH_CHANGED",
			`Your XP pays for ${plan.chests === 1 ? "1 rebirth" : `${plan.chests} rebirths`}, not ${times}. Nothing changed.`
		);
	}
	const row: RebirthDoc = {
		at: ctx.occurredAt,
		boost: plan.boost,
		chests: plan.chests,
		from: count,
		levelAfter: plan.levelAfter,
		levelBefore: level,
		score: profile.score ?? 0,
		spentXp: plan.spentXp,
		steamId: profile.steamId,
		to: plan.to,
		userId,
	};
	const rebirth = {
		at: row.at,
		count: plan.to,
		spentXp: (profile.rebirth?.spentXp ?? 0) + plan.spentXp,
	};
	const updated = await ProfileModel.updateOne(
		{
			_id: profile._id,
			"rebirth.count": count === 0 ? { $exists: false } : count,
		},
		{ $set: { rebirth } },
		{ session }
	);
	if (updated.matchedCount !== 1) {
		return ctx.reject("REBIRTH_CHANGED", "Reload and try again.");
	}
	await RebirthModel.create([{ _id: rowId, ...row }], { session });
	await ctx.rewards.grant(
		userId,
		Array.from({ length: plan.chests }, () => ({
			found: { method: "rebirth" as const },
			kind: "chest" as const,
			tier: REBIRTH_CHEST_TIER,
		})),
		{
			earned: { kind: "rebirth", numbers: [plan.to] },
			reason: "rebirth",
		}
	);
	const record = toRecord(row);
	await shareRebirth(
		userId,
		{
			boost: record.boost,
			chests: record.chests,
			from: record.from,
			to: record.to,
			...creditBoost(record.to),
		},
		{
			now: ctx.occurredAt,
			refId: String(rowId),
			refType: "Rebirth",
			session,
		}
	);
	await tellGame(ctx, record, { rebirth, score: profile.score ?? 0 });
	return record;
}

/**
 * `economy.rebirth`: the in-game confirm (`!rebirth`), with the same checks
 * as `POST /api/me/rebirth`.
 */
export async function rebirthInGame(
	ctx: EventCtx,
	input: RebirthInput
): Promise<GameRebirthResult> {
	const record = await applyRebirth(ctx, input, new mongoose.Types.ObjectId());
	return {
		at: Math.floor(Date.parse(record.at) / 1000),
		boostPct: rebirthBoostPct(record.to),
		chests: record.chests,
		from: record.from,
		levelAfter: record.levelAfter,
		levelBefore: record.levelBefore,
		spentXp: record.spentXp,
		to: record.to,
	};
}

/** `POST /api/me/rebirth`: `count` rebirths, 1 when the caller names no number. */
export async function confirmRebirth(
	userId: string,
	from: number,
	count = 1,
	now = new Date()
): Promise<RebirthResult> {
	const rowId = new mongoose.Types.ObjectId();
	const rebirth = await runSiteAction(
		{
			ledgerRef: { id: rowId, type: "Rebirth" },
			now,
			type: "site.rebirth",
			userId,
		},
		(ctx) => applyRebirth(ctx, { count, from }, rowId)
	);
	return { rebirth, status: await rebirthStatus(userId) };
}
