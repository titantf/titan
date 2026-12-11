// Novus MvM stats ingestion (new; §13 presentation-gamemodes): `mvm.wave`
// writes one `NovusWave` row per player of a finished wave, and
// `mvm.mission.complete` one `NovusMissionCompletion` row per player, both
// under the game's `NovusSession` (code = the plugin's `sessionKey`). The
// mission is resolved from the stats catalogue (`NovusMap` by name,
// `NovusMission` by popfile suffix); unknown missions are stored without one.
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
	const rows = p.players
		.filter((pl) => {
			if (seen.has(pl.steamId)) {
				return false;
			}
			seen.add(pl.steamId);
			return true;
		})
		.map((pl) => ({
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
			wave: p.wave,
		}));
	await NovusWaveModel.insertMany(rows, { session: ctx.session });
	ctx.audit({ map: p.map, sessionKey: p.sessionKey, wave: p.wave });
	return {
		missionId: missionId ? String(missionId) : null,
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
	await NovusMissionCompletionModel.insertMany(
		players.map((steamId) => ({
			completedAt: ctx.occurredAt,
			sessionId,
			steamId,
			time: p.durationSec,
		})),
		{ session: ctx.session }
	);
	ctx.audit({ map: p.map, sessionKey: p.sessionKey, waves: p.waves });
	return { rows: players.length, sessionId: String(sessionId) };
}
