// MvM runs of 2018 were imported with SteamIDs whose last digit is missing
// (#2878), so nobody's name, picture or profile belongs to them. The full id is
// one of ten; it is filled in where exactly one of those is a player we know,
// and the rest stay as they are. Run by scripts/repair-old-run-ids.ts; a second
// run finds nothing new.
import {
	GamePlayerStateModel,
	NovusMissionCompletionModel,
	NovusPlayerModel,
	NovusWaveModel,
	ProfileModel,
} from "@hype/db";

import { legacyRosterEntry } from "../flair/legacy";

/** A SteamID64 without its last digit. */
const SHORT_ID = /^7656119\d{9}$/;
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
/** Short ids looked up in one go, ten full ids each. */
const BATCH = 10;

type AnyCollection = (typeof ProfileModel)["collection"];

/** Where the short ids are. A function: the models connect after this file loads. */
const repaired = (): Record<keyof RepairedIds["rows"], AnyCollection> => ({
	players: NovusPlayerModel.collection,
	runs: NovusMissionCompletionModel.collection,
	waves: NovusWaveModel.collection,
});

/** Where a player can be known from besides the Titan 2 roster, each with an index on `steamId`. */
const knownFrom = (): AnyCollection[] => [
	ProfileModel.collection,
	GamePlayerStateModel.collection,
	NovusPlayerModel.collection,
	NovusMissionCompletionModel.collection,
];

export interface RepairedIds {
	/** Short ids by how many known players they fit. */
	ids: { many: number; none: number; one: number };
	/** Rows that got (or, in a dry run, would get) the full id. */
	rows: { players: number; runs: number; waves: number };
}

/** The known players each of these short ids can be. */
async function playersOf(short: readonly string[]) {
	const possible = short.flatMap((id) =>
		DIGITS.map((digit) => `${id}${digit}`)
	);
	const found = await Promise.all([
		...knownFrom().map((from) =>
			from.distinct("steamId", { steamId: { $in: possible } })
		),
		// The roster is read in one file only, one player at a time.
		...possible.map(async (id) => ((await legacyRosterEntry(id)) ? [id] : [])),
	]);
	return Map.groupBy(new Set(found.flat().map(String)), (id) =>
		id.slice(0, -1)
	);
}

async function shortIds(): Promise<string[]> {
	const found = await Promise.all(
		Object.values(repaired()).map((rows) =>
			rows.distinct("steamId", { steamId: SHORT_ID })
		)
	);
	return [...new Set(found.flat().map(String))].sort();
}

/** Gives the rows of one short id the full one, or only counts them. */
async function repairOne(short: string, steamId: string, write: boolean) {
	const own = { steamId: short };
	const { players, runs, waves } = repaired();
	const change = async (rows: AnyCollection) =>
		write
			? (await rows.updateMany(own, { $set: { steamId } })).modifiedCount
			: await rows.countDocuments(own);
	return {
		// One row per player holds their points: the full id may have its own.
		players: (await players.findOne({ steamId })) ? 0 : await change(players),
		runs: await change(runs),
		waves: await change(waves),
	};
}

/** Repairs what is certain; with `write` false it only counts. */
export async function repairOldRunIds(write: boolean): Promise<RepairedIds> {
	const result: RepairedIds = {
		ids: { many: 0, none: 0, one: 0 },
		rows: { players: 0, runs: 0, waves: 0 },
	};
	const all = await shortIds();
	for (let at = 0; at < all.length; at += BATCH) {
		const short = all.slice(at, at + BATCH);
		// biome-ignore lint/performance/noAwaitInLoops: one batch at a time, to stay light on the database
		const known = await playersOf(short);
		for (const id of short) {
			const [steamId, another] = known.get(id) ?? [];
			if (!steamId || another) {
				result.ids[another ? "many" : "none"] += 1;
				continue;
			}
			result.ids.one += 1;
			// biome-ignore lint/performance/noAwaitInLoops: one player at a time, as above
			const rows = await repairOne(id, steamId, write);
			result.rows.players += rows.players;
			result.rows.runs += rows.runs;
			result.rows.waves += rows.waves;
		}
	}
	return result;
}
