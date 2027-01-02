// The stadium of the day (#6993): one map in each region whose pets earn double
// that UTC day, so that players meet there.
import { randomInt } from "node:crypto";
import {
	GAME_SERVER_REGIONS,
	type GameServerRegion,
	MapDayModel,
	PetStadiumPickModel,
} from "@hype/db";

import { logEvent } from "../../../lib/request-log";
import { loadRotations } from "../../servers/rotations";
import { countingServers, stadiumMap } from "./stadium-maps";
import { payDay } from "./stadium-state";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** One of the maps of a region that were played most, so that it comes up. */
const MOST_PLAYED = 20;
/** The days that count for that, and in which a map is not picked again. */
const LOOK_BACK_DAYS = 7;

/** The maps in the rotation of our servers in `region`. */
async function regionMaps(region: GameServerRegion): Promise<string[]> {
	const [rotations, servers] = await Promise.all([
		loadRotations(),
		countingServers({ region }),
	]);
	const maps = servers
		.flatMap((id) => rotations.get(String(id))?.groups ?? [])
		.flatMap((group) => group.maps)
		.map(stadiumMap);
	return [...new Set(maps)];
}

/** How long each map was played since `day`. */
async function playSince(day: string): Promise<Map<string, number>> {
	const rows = await MapDayModel.aggregate<{ _id: string; seconds: number }>([
		{ $match: { day: { $gte: day }, sampleSeconds: { $gt: 0 } } },
		{ $group: { _id: "$mapName", seconds: { $sum: "$sampleSeconds" } } },
	]);
	const played = new Map<string, number>();
	for (const { _id, seconds } of rows) {
		const map = stadiumMap(_id);
		played.set(map, (played.get(map) ?? 0) + seconds);
	}
	return played;
}

/** A map for `region`, or null when no server of ours there has a rotation. */
async function choose(
	region: GameServerRegion,
	now: Date
): Promise<string | null> {
	const since = payDay(new Date(now.getTime() - LOOK_BACK_DAYS * DAY_MS));
	const [maps, played, last] = await Promise.all([
		regionMaps(region),
		playSince(since),
		PetStadiumPickModel.distinct("map", { day: { $gte: since }, region }),
	]);
	// A Mann vs. Machine server has few places, and nobody joins a running mission.
	const open = maps.filter((map) => !map.startsWith("mvm_"));
	const most = (open.length > 0 ? open : maps)
		.sort(
			(a, b) =>
				(played.get(b) ?? 0) - (played.get(a) ?? 0) || a.localeCompare(b)
		)
		.slice(0, MOST_PLAYED);
	const fresh = most.filter((map) => !last.includes(map));
	const from = fresh.length > 0 ? fresh : most;
	return from.length > 0 ? (from[randomInt(from.length)] ?? null) : null;
}

/**
 * The map of the stadium of the day in `region`, or null when no server of ours
 * there has a rotation. The first one to ask on a day picks it, so this writes:
 * never call it inside a transaction.
 */
export async function stadiumOfDay(
	region: GameServerRegion,
	now: Date
): Promise<string | null> {
	const key = { day: payDay(now), region };
	const kept = await PetStadiumPickModel.findOne(key, { map: 1 }).lean<{
		map: string;
	}>();
	if (kept) {
		return kept.map;
	}
	const map = await choose(region, now);
	if (!map) {
		return null;
	}
	// Two at once: the one that is written first counts.
	const pick = await PetStadiumPickModel.findOneAndUpdate(
		key,
		{ $setOnInsert: { map } },
		{ returnDocument: "after", upsert: true }
	).lean<{ map: string }>();
	return pick?.map ?? null;
}

/** The maps that are a stadium of the day now, in any region. Only reads. */
export async function stadiumsOfDay(now: Date): Promise<Set<string>> {
	return new Set(
		await PetStadiumPickModel.distinct("map", { day: payDay(now) })
	);
}

/** Is `map` the stadium of the day in `region`, or in any region without one? */
export async function isStadiumOfDay(
	map: string,
	now: Date,
	region?: GameServerRegion
): Promise<boolean> {
	return region
		? (await stadiumOfDay(region, now)) === map
		: (await stadiumsOfDay(now)).has(map);
}

/**
 * Pick the stadiums of the day before anybody asks. The next day's are picked an
 * hour early, so that the first hours that end on it are paid double too.
 */
export async function pickStadiumsOfDay(now = new Date()): Promise<void> {
	for (const at of [now, new Date(now.getTime() + HOUR_MS)]) {
		for (const region of GAME_SERVER_REGIONS) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: a few small reads, every 5 minutes
				await stadiumOfDay(region, at);
			} catch (error) {
				// The hours are still counted and paid; the next run tries again.
				logEvent(
					"error",
					{ action: "pets.stadium_pick_failed", region },
					error
				);
			}
		}
	}
}
