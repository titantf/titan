// Novus MvM stats ingestion (new; §13 presentation-gamemodes): `mvm.wave`
// writes one `NovusWave` row per player of a finished wave, and
// `mvm.mission.complete` one `NovusMissionCompletion` row per player, both
// under the game's `NovusSession` (code = the plugin's `sessionKey`). The
// mission is resolved from the stats catalogue (`NovusMap` by name,
// `NovusMission` by popfile suffix); unknown missions are stored without one.
// A completion also gets its rating: stars, credit grade and bonus XP (#1483,
// ./mvm-rating.ts).
// Exactly-once comes from the event id: rows are only written by the event's
// transaction.
import {
	NovusMapModel,
	NovusMissionCompletionModel,
	NovusMissionModel,
	NovusSessionModel,
	NovusWaveModel,
} from "@hype/db";
import type { mvmMissionComplete, mvmWave } from "@hype/game-contract";
import type { z } from "zod";

import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { payRating, rateMission } from "./mvm-rating";
import { bestMission, bestWave, isRecord, runShare } from "./mvm-times";

type WavePayload = z.infer<(typeof mvmWave)["payload"]>;
type MissionPayload = z.infer<(typeof mvmMissionComplete)["payload"]>;

/** `mvm_bigrock_advanced1` on `mvm_bigrock` → `advanced1` ('' = default mission). */
export function popfileSuffix(map: string, popfile: string): string {
	if (popfile === "" || popfile === map) {
		return "";
	}
	if (popfile.startsWith(`${map}_`)) {
		return popfile.slice(map.length + 1);
	}
	return popfile;
}

async function resolveMission(
	ctx: EventCtx,
	map: string,
	popfile: string
): Promise<ObjectId | null> {
	const mapDoc = await NovusMapModel.findOne(
		{ name: map },
		{ _id: 1 },
		{ session: ctx.session }
	).lean<{ _id: ObjectId }>();
	if (!mapDoc) {
		return null;
	}
	const mission = await NovusMissionModel.findOne(
		{ mapId: mapDoc._id, popfile: popfileSuffix(map, popfile) },
		{ _id: 1 },
		{ session: ctx.session }
	).lean<{ _id: ObjectId }>();
	return mission?._id ?? null;
}

/** The game's session (created by its first wave or completion). */
async function sessionFor(ctx: EventCtx, code: string): Promise<ObjectId> {
	const existing = await NovusSessionModel.findOne(
		{ code },
		{ _id: 1 },
		{ session: ctx.session }
	).lean<{ _id: ObjectId }>();
	if (existing) {
		return existing._id;
	}
	const [created] = await NovusSessionModel.create(
		[{ code, playedAt: ctx.occurredAt }],
		{ session: ctx.session }
	);
	if (!created) {
		return ctx.retry("SESSION_UNAVAILABLE");
	}
	return created._id as ObjectId;
}

export async function applyMvmWave(ctx: EventCtx, p: WavePayload) {
	const sessionId = await sessionFor(ctx, p.sessionKey);
	const missionId = await resolveMission(ctx, p.map, p.popfile);
	const seen = new Set<string>();
	const players = p.players.filter((pl) => {
		if (seen.has(pl.steamId)) {
			return false;
		}
		seen.add(pl.steamId);
		return true;
	});
	const field = {
		map: p.map,
		popfile: p.popfile,
		teamSize: players.length,
		x1000: p.x1000 ?? false,
	};
	const best = await bestWave(ctx, field, p.wave);
	const rows = players.map((pl) => ({
		...field,
		assists: pl.assists,
		canteens: pl.canteens,
		cash: pl.cash,
		class: pl.class,
		damage: pl.damage,
		deaths: pl.deaths,
		endTick: p.endTick,
		giantDamage: pl.giantDamage,
		giantKills: pl.giantKills,
		kills: pl.kills,
		missionId,
		playedAt: ctx.occurredAt,
		score: pl.score,
		sessionId,
		startTick: p.startTick,
		steamId: pl.steamId,
		success: p.success,
		tankDamage: pl.tankDamage,
		time: p.durationSec,
		unranked: p.unranked,
		wave: p.wave,
	}));
	await NovusWaveModel.insertMany(rows, { session: ctx.session });
	ctx.audit({ map: p.map, sessionKey: p.sessionKey, wave: p.wave });
	return {
		best,
		missionId: missionId ? String(missionId) : null,
		record: p.success && isRecord(p, best),
		rows: rows.length,
		sessionId: String(sessionId),
	};
}

export async function applyMvmMissionComplete(
	ctx: EventCtx,
	p: MissionPayload
) {
	const sessionId = await sessionFor(ctx, p.sessionKey);
	const players = [...new Set(p.players)];
	const share = await runShare(ctx, sessionId);
	const field = {
		map: p.map,
		popfile: p.popfile,
		teamSize: Math.max(share.teamSize, players.length),
		x1000: p.x1000 ?? false,
	};
	const best = await bestMission(ctx, field);
	const rating = await rateMission(ctx, field, p);
	// Before the rows: a player who has one for this run was paid already.
	const paid = await payRating(ctx, {
		p,
		players,
		rating,
		sessionId,
		waves: share.waves,
	});
	await NovusMissionCompletionModel.insertMany(
		players.map((steamId) => ({
			...field,
			bonusXp: paid.get(steamId) ?? 0,
			completedAt: ctx.occurredAt,
			creditGrade: rating.grade ?? undefined,
			creditsAcquired: p.creditsAcquired,
			creditsDropped: p.creditsDropped,
			fightTime: p.fightSec,
			sessionId,
			stars: rating.stars ?? undefined,
			steamId,
			time: p.durationSec,
			unranked: p.unranked,
			waves: p.waves,
			wavesPlayed: share.waves.get(steamId) ?? 0,
		})),
		{ session: ctx.session }
	);
	ctx.audit({
		creditGrade: rating.grade,
		map: p.map,
		paid: paid.size,
		sessionKey: p.sessionKey,
		stars: rating.stars,
		waves: p.waves,
	});
	return {
		best,
		bonus: [...paid].map(([steamId, xp]) => ({ steamId, xp })),
		creditGrade: rating.grade,
		record: isRecord(p, best),
		rows: players.length,
		sessionId: String(sessionId),
		stars: rating.stars,
		times: rating.times,
	};
}
