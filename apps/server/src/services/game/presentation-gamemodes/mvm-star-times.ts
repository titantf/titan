// MvM star times (#1483): how fast a mission must be for 2 to 5 stars. They come
// from the recorded ranked clears of the same mission, team size and x1000
// setting, worked out once a day by the job `mvm-star-times`; with too few
// clears they come from the number of waves. The rules and numbers are in
// @hype/game-contract (MVM_RATING). A changed time never touches stars already
// given: those are kept on the completion rows.
import { NovusMissionCompletionModel, NovusStarTimesModel } from "@hype/db";
import {
	clearedStarTimes,
	fallbackStarTimes,
	MVM_RATING,
	type MvmStarTimes,
	type MvmStarTimesQuery,
	type MvmStarTimesResponse,
	stepStarTimes,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import { utcDay } from "./common";
import type { TimeField } from "./mvm-times";

const STORED = { _id: 0, clears: 1, day: 1, times: 1 } as const;

interface Stored {
	clears: number;
	day: string;
	times: number[];
}

const asTimes = (stored: Stored | null, waves: number): MvmStarTimes =>
	stored?.times.length === 4
		? (stored.times as MvmStarTimes)
		: fallbackStarTimes(waves);

/** The star times a finished run is rated with. */
export async function starTimesOf(
	ctx: EventCtx,
	{ map, popfile, teamSize, x1000 }: TimeField,
	waves: number
): Promise<MvmStarTimes> {
	const stored = await NovusStarTimesModel.findOne(
		{ map, popfile, teamSize, x1000 },
		STORED,
		{ session: ctx.session }
	).lean<Stored>();
	return asTimes(stored, waves);
}

/** `GET /mvm/star-times`: the same times, before and while the mission is played. */
export async function readStarTimes(
	query: MvmStarTimesQuery
): Promise<MvmStarTimesResponse> {
	const stored = await NovusStarTimesModel.findOne(
		{
			map: query.map,
			popfile: query.popfile,
			teamSize: query.teamSize,
			x1000: query.x1000 === "1",
		},
		STORED
	).lean<Stored>();
	return { clears: stored?.clears ?? 0, times: asTimes(stored, query.waves) };
}

interface ClearedField {
	_id: TimeField;
	/** Seconds of each ranked clear. */
	clears: number[];
	waves: number;
}

/**
 * Works the star times out again from every recorded ranked clear. A run
 * counts once, however many players it had. A mission's times change at most
 * once per UTC day, so running it again the same day does nothing.
 */
export async function updateStarTimes(
	now = new Date()
): Promise<{ missions: number; updated: number }> {
	const day = utcDay(now);
	const fields = await NovusMissionCompletionModel.aggregate<ClearedField>([
		{ $match: { unranked: "" } },
		{
			$group: {
				_id: {
					map: "$map",
					popfile: "$popfile",
					sessionId: "$sessionId",
					teamSize: "$teamSize",
					x1000: "$x1000",
				},
				time: { $min: "$time" },
				waves: { $max: "$waves" },
			},
		},
		{
			$group: {
				_id: {
					map: "$_id.map",
					popfile: "$_id.popfile",
					teamSize: "$_id.teamSize",
					x1000: "$_id.x1000",
				},
				clears: { $push: "$time" },
				waves: { $max: "$waves" },
			},
		},
		{
			$match: {
				[`clears.${MVM_RATING.clearsNeeded - 1}`]: { $exists: true },
			},
		},
	]).allowDiskUse(true);
	let updated = 0;
	for (const { _id: field, clears, waves } of fields) {
		const target = clearedStarTimes(clears);
		if (!target) {
			continue;
		}
		const key = {
			map: field.map,
			popfile: field.popfile,
			teamSize: field.teamSize,
			x1000: field.x1000,
		};
		// biome-ignore lint/performance/noAwaitInLoops: one mission after the other keeps the job light
		const before = await NovusStarTimesModel.findOne(
			key,
			STORED
		).lean<Stored>();
		if (before && before.day >= day) {
			continue;
		}
		const times = stepStarTimes(asTimes(before, waves), target);
		await NovusStarTimesModel.updateOne(
			key,
			{ $set: { clears: clears.length, day, times } },
			{ upsert: true }
		);
		updated += 1;
	}
	return { missions: fields.length, updated };
}
