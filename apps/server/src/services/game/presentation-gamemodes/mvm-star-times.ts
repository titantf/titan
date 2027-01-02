// MvM star times (#1483): how fast a mission and each of its waves must be for
// 2 to 5 stars. They are worked out from the robots of the loaded mission file,
// which the game server sends, and from the recorded ranked clears of the same
// mission, team size, x1000 setting and upgrade list (mvmStarPlan in
// @hype/game-contract has the rules). `NovusStarTimes` keeps both. A mission
// without robots to read starts from ./mvm-star-start.ts; one on no list of the
// servers has no star times then, and nothing shows. Runs that finished before
// their mission had star times are rated later by ./mvm-rate-again.ts.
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
	isReadableLoad,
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
	perStar,
	stepStarTimes,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import { utcDay } from "./common";
import { bestTimes } from "./mvm-bests";
import { isTooShort } from "./mvm-short-missions";
import {
	borrowedLoad,
	listedTimes,
	type MissionFacts,
	missionFacts,
	pooledFactor,
	type SentLoad,
	sentLoads,
} from "./mvm-star-start";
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

/** A field as one text, to find it again. */
export const fieldId = (field: TimeField): string =>
	JSON.stringify([
		field.map,
		field.popfile,
		field.teamSize,
		Boolean(field.x1000),
		Boolean(field.extendedUpgrades),
	]);

/**
 * The team size of the row with a mission's clears of every team size (#7008): no
 * team has it. Its times are those of a team of four.
 */
const EVERY_TEAM = 0;

/** The field whose row has the clears that count for `field`. */
const clearsField = (field: TimeField): TimeField =>
	pooledFactor(field) === null ? field : { ...field, teamSize: EVERY_TEAM };

const asTimes = (stored: Stored | null): MvmStarTimes | null =>
	stored?.times.length === 4 ? (stored.times as MvmStarTimes) : null;

function readStored(
	field: TimeField,
	session?: mongoose.ClientSession
): Promise<Stored | null> {
	return NovusStarTimesModel.findOne(keyOf(clearsField(field)), STORED)
		.session(session ?? null)
		.lean<Stored>();
}

/** What star times start from when the field itself has no robots to read. */
interface Start {
	facts: MissionFacts;
	/** The mission's robots for other team sizes and difficulties. */
	sent: readonly SentLoad[];
}

const ownLoad = (stored: Stored | null, { load }: Loaded): MvmLoad | null => {
	const own = load ?? stored?.load;
	return own && isReadableLoad(own) ? own : null;
};

/** Clears are runs without modifiers: with one on, they do not count. */
const clearsThatCount = (stored: Stored | null, { mods = [] }: Loaded) =>
	mods.length > 0 ? 0 : (stored?.clears ?? 0);

/** Whether the robots of another team size or difficulty are of use. */
const wantsOthers = (
	field: TimeField,
	stored: Stored | null,
	loaded: Loaded
): boolean =>
	!ownLoad(stored, loaded) &&
	clearsThatCount(stored, loaded) < MVM_RATING.clearsNeeded &&
	pooledFactor(field) === null;

function planFrom(
	field: TimeField,
	stored: Stored | null,
	loaded: Loaded,
	{ facts, sent }: Start
): MvmStarPlan | null {
	const { teamSize, x1000 } = field;
	const { mods = [] } = loaded;
	const own = ownLoad(stored, loaded);
	const other = wantsOthers(field, stored, loaded)
		? borrowedLoad(field, sent)
		: null;
	const factor = pooledFactor(field) ?? 1;
	const times = mods.length > 0 ? null : asTimes(stored);
	return mvmStarPlan({
		cleared: times && perStar((i) => Math.round(times[i] * factor)),
		clears: clearsThatCount(stored, loaded),
		listed: listedTimes(facts, teamSize),
		load: own ?? other?.load ?? null,
		team: { mods, teamSize: other?.teamSize ?? teamSize, x1000 },
	});
}

async function readPlan(
	field: TimeField,
	stored: Stored | null,
	loaded: Loaded,
	session?: mongoose.ClientSession
): Promise<MvmStarPlan | null> {
	return planFrom(field, stored, loaded, {
		facts: await missionFacts(field),
		sent: wantsOthers(field, stored, loaded)
			? await sentLoads([field], session)
			: [],
	});
}

/** The star times a run is rated with, or null while there are none. */
export async function starPlanOf(
	field: TimeField,
	loaded: Loaded = {},
	session?: mongoose.ClientSession
): Promise<MvmStarPlan | null> {
	return readPlan(field, await readStored(field, session), loaded, session);
}

/** The waves of a plan as they are sent: an empty list for one without star times. */
const sentWaves = (plan: MvmStarPlan | null): MissionWaveTimes[] =>
	(plan?.waves ?? []).map((times): MissionWaveTimes => times ?? []);

/** Star time rows read for one mission: a row per team size and name. */
const MAX_TEAMS = 200;
/** The team sizes every mission shows: a server takes ten defenders. */
const TEAM_SIZES = Array.from({ length: 10 }, (_, i) => i + 1);

/**
 * The star times of a mission for every team size, without modifiers: what the
 * records pages and the in-game records show (#1893). `names` is every name the
 * mission was saved under; the one with the most clears counts.
 */
export async function starPlansOf(
	names: readonly Pick<TimeField, "map" | "popfile">[],
	{
		extendedUpgrades,
		teamSize,
		x1000,
	}: { extendedUpgrades: boolean; teamSize?: number; x1000: boolean }
): Promise<MissionTeamStars[]> {
	const [name] = names;
	if (!name) {
		return [];
	}
	const [rows, facts, sent] = await Promise.all([
		NovusStarTimesModel.find(
			{
				$or: names.map(({ map, popfile }) => ({ map, popfile })),
				extendedUpgrades: extendedUpgrades ? true : null,
				x1000,
			},
			{ ...STORED, map: 1, popfile: 1, teamSize: 1 }
		)
			.sort({ clears: -1, teamSize: 1 })
			.limit(MAX_TEAMS)
			.lean<(Stored & Pick<TimeField, "map" | "popfile" | "teamSize">)[]>(),
		missionFacts(name),
		sentLoads(names),
	]);
	const sizes =
		teamSize === undefined
			? new Set([...TEAM_SIZES, ...rows.map((row) => row.teamSize)])
			: [teamSize];
	return [...sizes]
		.filter((size) => size !== EVERY_TEAM)
		.sort((a, b) => a - b)
		.flatMap((size): MissionTeamStars[] => {
			const field = { ...name, extendedUpgrades, teamSize: size, x1000 };
			const from = clearsField(field).teamSize;
			const own = rows.filter((row) => row.teamSize === from);
			for (const stored of own.length > 0 ? own : [null]) {
				const plan = planFrom(field, stored, {}, { facts, sent });
				if (plan) {
					return [
						{
							clears: stored?.clears ?? 0,
							estimated: plan.estimated,
							teamSize: size,
							times: plan.times,
							waves: sentWaves(plan),
						},
					];
				}
			}
			return [];
		});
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
		{ $or: fields.map((field) => keyOf(clearsField(field))) },
		{
			...STORED,
			extendedUpgrades: 1,
			map: 1,
			popfile: 1,
			teamSize: 1,
			x1000: 1,
		}
	)
		.limit(fields.length)
		.lean<(Stored & TimeField)[]>();
	const stored = new Map(rows.map((row) => [fieldId(row), row]));
	const wanted = fields.map((field) => ({
		field,
		row: stored.get(fieldId(clearsField(field))) ?? null,
	}));
	const others = wanted.filter(({ field, row }) => wantsOthers(field, row, {}));
	const sent = Map.groupBy(
		others.length > 0 ? await sentLoads(others.map(({ field }) => field)) : [],
		({ map, popfile }) => `${map}/${popfile}`
	);
	const plans = await Promise.all(
		wanted.map(async ({ field, row }) => ({
			clears: row?.clears ?? -1, // one with a row comes before one without
			field,
			times: planFrom(
				field,
				row,
				{},
				{
					facts: await missionFacts(field),
					sent: sent.get(`${field.map}/${field.popfile}`) ?? [],
				}
			)?.times,
		}))
	);
	return plans
		.sort((a, b) => b.clears - a.clears)
		.flatMap(({ field, times }) => (times ? [{ field, times }] : []));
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
	const plan = await readPlan(field, stored, body);
	return {
		...best,
		clears: stored?.clears ?? 0,
		estimated: plan?.estimated ?? false,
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

/**
 * The clears of a mission with objectives count together, whatever the team size:
 * each one as a team of four would have needed for it.
 */
function poolTeams(fields: readonly ClearedField[]): ClearedField[] {
	const out = new Map<string, ClearedField>();
	for (const { _id, clears } of fields) {
		const field = clearsField(_id);
		const factor = pooledFactor(_id) ?? 1;
		const id = fieldId(field);
		const one = out.get(id) ?? { _id: field, clears: [] };
		one.clears.push(...clears.map((seconds) => seconds / factor));
		out.set(id, one);
	}
	return [...out.values()];
}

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
	const teams = await NovusMissionCompletionModel.aggregate<ClearedField>([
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
	const fields = poolTeams(teams);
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
