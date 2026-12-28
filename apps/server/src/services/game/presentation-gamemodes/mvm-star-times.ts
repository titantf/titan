// MvM star times (#1483): how fast a mission and each of its waves must be for
// 2 to 5 stars. They are worked out from the robots of the loaded mission file,
// which the game server sends, and from the recorded ranked clears of the same
// mission, team size, x1000 setting and upgrade list (mvmStarPlan in
// @hype/game-contract has the rules). `NovusStarTimes` keeps both. Without
// either a mission has no star times, and nothing shows. Runs that finished
// before their mission had star times are rated later by ./mvm-rate-again.ts.
import type {
	MissionStarTimes,
	MissionTeamStars,
	MissionWaveTimes,
} from "@hype/contracts/mission-stars";
import {
	type mongoose,
	NovusMissionCompletionModel,
	NovusStarTimesModel,
} from "@hype/db";
import {
	clearedStarTimes,
	MVM_RATING,
	MVM_SHORT_MISSION,
	type MvmLoad,
	type MvmStarPlan,
	type MvmStars,
	type MvmStarTimes,
	type MvmStarTimesBody,
	type MvmStarTimesResponse,
	mvmStarPlan,
	mvmStars,
	stepStarTimes,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import { utcDay } from "./common";
import { bestTimes } from "./mvm-bests";
import { isTooShort } from "./mvm-short-missions";
import type { TimeField } from "./mvm-times";

const STORED = { _id: 0, clears: 1, day: 1, load: 1, times: 1 } as const;

interface Stored {
	clears: number;
	day: string;
	load?: MvmLoad;
	times: number[];
}

/** What a game server says about the loaded mission. */
interface Loaded {
	load?: MvmLoad;
	mods?: readonly string[];
}

/**
 * The row of a field. Rows of TF2's own upgrades have no `extendedUpgrades`:
 * null finds them, and is the same to the unique index.
 */
const keyOf = ({
	extendedUpgrades,
	map,
	popfile,
	teamSize,
	x1000,
}: TimeField) => ({
	extendedUpgrades: extendedUpgrades ? true : null,
	map,
	popfile,
	teamSize,
	x1000,
});

const asTimes = (stored: Stored | null): MvmStarTimes | null =>
	stored?.times.length === 4 ? (stored.times as MvmStarTimes) : null;

function readStored(
	field: TimeField,
	session?: mongoose.ClientSession
): Promise<Stored | null> {
	return NovusStarTimesModel.findOne(keyOf(field), STORED)
		.session(session ?? null)
		.lean<Stored>();
}

/** Clears are runs without modifiers: with one on, only the robots count. */
function planFrom(
	field: TimeField,
	stored: Stored | null,
	{ load, mods = [] }: Loaded
): MvmStarPlan | null {
	const { teamSize, x1000 } = field;
	return mvmStarPlan({
		cleared: mods.length > 0 ? null : asTimes(stored),
		clears: stored?.clears ?? 0,
		load: load ?? stored?.load ?? null,
		team: { mods, teamSize, x1000 },
	});
}

/** The star times a run is rated with, or null while there are none. */
export async function starPlanOf(
	field: TimeField,
	loaded: Loaded = {},
	session?: mongoose.ClientSession
): Promise<MvmStarPlan | null> {
	return planFrom(field, await readStored(field, session), loaded);
}

/** The waves of a plan as they are sent: an empty list for one without star times. */
const sentWaves = (plan: MvmStarPlan | null): MissionWaveTimes[] =>
	(plan?.waves ?? []).map((times): MissionWaveTimes => times ?? []);

/** Star time rows read for one mission: a row per team size and name. */
const MAX_TEAMS = 200;

/**
 * The star times of a mission for every team size that has them, without
 * modifiers: what the records pages and the in-game records show (#1893).
 * `names` is every name the mission was saved under; the one with the most
 * clears counts.
 */
export async function starPlansOf(
	names: readonly Pick<TimeField, "map" | "popfile">[],
	{
		extendedUpgrades,
		teamSize,
		x1000,
	}: { extendedUpgrades: boolean; teamSize?: number; x1000: boolean }
): Promise<MissionTeamStars[]> {
	if (names.length === 0) {
		return [];
	}
	const rows = await NovusStarTimesModel.find(
		{
			$or: names.map(({ map, popfile }) => ({ map, popfile })),
			extendedUpgrades: extendedUpgrades ? true : null,
			x1000,
			...(teamSize === undefined ? {} : { teamSize }),
		},
		{ ...STORED, map: 1, popfile: 1, teamSize: 1 }
	)
		.sort({ clears: -1, teamSize: 1 })
		.limit(MAX_TEAMS)
		.lean<(Stored & Pick<TimeField, "map" | "popfile" | "teamSize">)[]>();
	const out = new Map<number, MissionTeamStars>();
	for (const row of rows) {
		const plan = planFrom({ ...row, extendedUpgrades, x1000 }, row, {});
		if (plan && !out.has(row.teamSize)) {
			out.set(row.teamSize, {
				clears: row.clears,
				teamSize: row.teamSize,
				times: plan.times,
				waves: sentWaves(plan),
			});
		}
	}
	return [...out.values()].sort((a, b) => a.teamSize - b.teamSize);
}

/** The star times of a whole mission for one team size, as `field` is saved. */
export interface FieldStarTimes {
	field: TimeField;
	times: MissionStarTimes;
}

/** The same for many missions at once, the one with the most clears first. */
export async function starTimesOf(
	fields: readonly TimeField[]
): Promise<FieldStarTimes[]> {
	if (fields.length === 0) {
		return [];
	}
	const rows = await NovusStarTimesModel.find(
		{ $or: fields.map(keyOf) },
		{
			...STORED,
			extendedUpgrades: 1,
			map: 1,
			popfile: 1,
			teamSize: 1,
			x1000: 1,
		}
	)
		.sort({ clears: -1 })
		.limit(fields.length)
		.lean<(Stored & TimeField)[]>();
	return rows.flatMap((row) => {
		const field: TimeField = {
			extendedUpgrades: row.extendedUpgrades === true,
			map: row.map,
			popfile: row.popfile,
			teamSize: row.teamSize,
			x1000: row.x1000,
		};
		const plan = planFrom(field, row, {});
		return plan ? [{ field, times: plan.times }] : [];
	});
}

/** The stars of a won wave, and the star times they come from. */
export async function rateWave(
	ctx: EventCtx,
	field: TimeField,
	p: Loaded & {
		durationSec: number;
		success: boolean;
		unranked?: string;
		wave: number;
	}
): Promise<{ stars: MvmStars | null; times: MvmStarTimes | null }> {
	if (p.unranked === undefined) {
		return { stars: null, times: null }; // a plugin from before the ranked rules
	}
	const plan = await starPlanOf(field, p, ctx.session);
	const times = plan?.waves[p.wave - 1] ?? null;
	return {
		stars: times && p.success ? mvmStars(p.durationSec, times) : null,
		times,
	};
}

/**
 * `POST /mvm/star-times`: the star times and best times of the loaded mission,
 * before and while it is played. Keeps what the mission file has, for the runs
 * that are rated later. The robots are the same with every modifier.
 */
export async function readStarTimes(
	body: MvmStarTimesBody
): Promise<MvmStarTimesResponse> {
	const field: TimeField = {
		...keyOf(body),
		extendedUpgrades: body.extendedUpgrades,
	};
	if (body.load) {
		await NovusStarTimesModel.updateOne(
			keyOf(field),
			{ $set: { load: body.load } },
			{ upsert: true }
		);
	}
	const [stored, best, short] = await Promise.all([
		readStored(field),
		bestTimes(field, body.players),
		isTooShort(field, body.load),
	]);
	const plan = planFrom(field, stored, body);
	return {
		...best,
		clears: stored?.clears ?? 0,
		missionXpPercent: short ? Math.round(MVM_SHORT_MISSION.xpShare * 100) : 100,
		times: plan?.times ?? [],
		waves: sentWaves(plan),
	};
}

interface ClearedField {
	_id: TimeField;
	/** Seconds of each ranked clear, with parts of a second. */
	clears: number[];
}

const fieldId = (field: TimeField) =>
	JSON.stringify([
		field.map,
		field.popfile,
		field.teamSize,
		Boolean(field.x1000),
		Boolean(field.extendedUpgrades),
	]);

/**
 * Missions whose few clears count no more, such as a run that staff called
 * invalid, lose the times of them (#4034). With enough clears they keep them.
 */
async function dropEmptied(fields: readonly ClearedField[]): Promise<number> {
	const cleared = new Set(fields.map(({ _id }) => fieldId(_id)));
	const rows = await NovusStarTimesModel.find(
		{ clears: { $gt: 0, $lt: MVM_RATING.clearsNeeded } },
		{ extendedUpgrades: 1, map: 1, popfile: 1, teamSize: 1, x1000: 1 }
	).lean<(TimeField & { _id: mongoose.Types.ObjectId })[]>();
	const emptied = rows.filter((row) => !cleared.has(fieldId(row)));
	if (emptied.length > 0) {
		await NovusStarTimesModel.updateMany(
			{ _id: { $in: emptied.map(({ _id }) => _id) } },
			{ $set: { clears: 0, day: "", times: [] } }
		);
	}
	return emptied.length;
}

/**
 * Works out again what the recorded ranked clears ask for. A run counts once,
 * however many players it had. With enough clears the times change at most once
 * per UTC day.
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
					extendedUpgrades: { $eq: ["$extendedUpgrades", true] },
					map: "$map",
					popfile: "$popfile",
					sessionId: "$sessionId",
					teamSize: "$teamSize",
					x1000: "$x1000",
				},
				time: { $min: "$time" },
			},
		},
		{
			$group: {
				_id: {
					extendedUpgrades: "$_id.extendedUpgrades",
					map: "$_id.map",
					popfile: "$_id.popfile",
					teamSize: "$_id.teamSize",
					x1000: "$_id.x1000",
				},
				clears: { $push: "$time" },
			},
		},
	]).allowDiskUse(true);
	let updated = await dropEmptied(fields);
	for (const { _id, clears } of fields) {
		const target = clearedStarTimes(clears);
		if (!target) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one mission after the other keeps the job light
		const before = await readStored(_id);
		const known =
			(before?.clears ?? 0) >= MVM_RATING.clearsNeeded ? asTimes(before) : null;
		const same =
			!known &&
			before?.clears === clears.length &&
			target.every((time, i) => time === before.times[i]);
		if (same || (known && before && before.day >= day)) {
			continue;
		}
		const times = known ? stepStarTimes(known, target) : target;
		await NovusStarTimesModel.updateOne(
			keyOf(_id),
			{ $set: { clears: clears.length, day, times } },
			{ upsert: true }
		);
		updated += 1;
	}
	return { missions: fields.length, updated };
}
