// MvM wave and mission times (#1443): the best ranked time before this one, told
// to the game server in the event's result, and what each player did in a run.
// Times only compare within one mission, team size and x1000 setting.
import { NovusMissionCompletionModel, NovusWaveModel } from "@hype/db";

import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";

export interface TimeField {
	map: string;
	popfile: string;
	teamSize: number;
	x1000: boolean;
}

export async function bestWave(
	ctx: EventCtx,
	field: TimeField,
	wave: number
): Promise<number | null> {
	const row = await NovusWaveModel.findOne(
		{ ...field, success: true, unranked: "", wave },
		{ _id: 0, time: 1 },
		{ session: ctx.session }
	)
		.sort({ time: 1 })
		.lean<{ time: number }>();
	return row?.time ?? null;
}

export async function bestMission(
	ctx: EventCtx,
	field: TimeField
): Promise<number | null> {
	const row = await NovusMissionCompletionModel.findOne(
		{ ...field, unranked: "" },
		{ _id: 0, time: 1 },
		{ session: ctx.session }
	)
		.sort({ time: 1 })
		.lean<{ time: number }>();
	return row?.time ?? null;
}

/** A ranked time that is the first or beats the best; an equal time does not. */
export function isRecord(
	run: { durationSec: number; unranked?: string },
	best: number | null
): boolean {
	return run.unranked === "" && (best === null || run.durationSec < best);
}

/** The largest team of the run's won waves, and each player's number of them. */
export async function runShare(
	ctx: EventCtx,
	sessionId: ObjectId
): Promise<{ teamSize: number; waves: Map<string, number> }> {
	const rows = await NovusWaveModel.find(
		{ sessionId, success: true },
		{ _id: 0, steamId: 1, teamSize: 1, wave: 1 },
		{ session: ctx.session }
	).lean<{ steamId: string; teamSize?: number; wave: number }[]>();
	const played = new Map<string, Set<number>>();
	let teamSize = 0;
	for (const row of rows) {
		teamSize = Math.max(teamSize, row.teamSize ?? 0);
		const waves = played.get(row.steamId) ?? new Set<number>();
		waves.add(row.wave);
		played.set(row.steamId, waves);
	}
	return {
		teamSize,
		waves: new Map([...played].map(([id, waves]) => [id, waves.size])),
	};
}
