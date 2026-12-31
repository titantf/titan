// The staff side of the map of the week (titantf/titan#377): the map of a week,
// the list the other weeks go through, and the switch for the map pools. The
// pools themselves follow with the next run of the job (./run).
import { heldMap, heldMapMessage } from "@hype/contracts/held-maps";
import { isPoolMap, POOL_MAP_HINT } from "@hype/contracts/staff-map-pools";
import {
	MAP_WEEKS_AHEAD,
	mapWeeksToPick,
	type StaffMapWeek,
} from "@hype/contracts/staff-map-week";
import { utcWeek } from "@hype/contracts/utc-day";
import {
	MAP_WEEK_SETTINGS_KEY,
	MapWeekModel,
	type MapWeekRow,
	MapWeekSettingsModel,
	type mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { badRequest, HttpError } from "../../../lib/errors";
import { loadCatalog } from "../../maps/catalog";
import type { LogSave } from "../map-pools";
import { mapWeekSettings, pickByItself } from "./pick";

export const MAP_WEEK_LIST_CHANGED = {
	code: "MAP_WEEK_LIST_CHANGED",
	description: "The list is not the one in `was` any more",
	status: 409,
};

export const MAP_WEEK_CHANGED = {
	code: "MAP_WEEK_CHANGED",
	description: "The map of the week is not the one in `was` any more",
	status: 409,
};

/** Names written out in a staff log row or a message. */
const NAMES_SHOWN = 10;

const named = (maps: readonly string[]): string => {
	const more = maps.length - NAMES_SHOWN;
	const shown = maps.slice(0, NAMES_SHOWN).join(", ");
	return more > 0 ? `${shown} and ${more} more` : shown;
};

export async function staffMapWeek(now = new Date()): Promise<StaffMapWeek> {
	const week = utcWeek(now);
	const [{ list, live }, rows] = await Promise.all([
		mapWeekSettings(),
		MapWeekModel.find({
			$or: [{ _id: { $gte: week } }, { "pools.state": "added" }],
		})
			.sort({ _id: 1 })
			.lean<MapWeekRow[]>(),
	]);
	return {
		choices: rows
			.filter((row) => row._id >= week)
			.map(({ _id, by, map }) => ({ by, map, week: _id })),
		list,
		live,
		pools: rows.flatMap((row) =>
			row.pools
				.filter(({ state }) =>
					// Why a pool was left out means nothing while the switch is off.
					row._id === week ? live || state !== "skipped" : state === "added"
				)
				.map(({ at, map, message, name, poolId, state }) => ({
					at: at.toISOString(),
					map,
					message,
					name,
					poolId: String(poolId),
					state,
				}))
		),
		week,
	};
}

/** The names as the map library writes them, or 400 in words for staff. */
async function libraryNames(maps: readonly string[]): Promise<string[]> {
	// Read now: the list players see can miss a map staff added a moment ago.
	const known = await loadCatalog();
	const nameOf = new Map(known.map(({ name }) => [name.toLowerCase(), name]));
	const unknown = maps.filter((map) => !nameOf.has(map.toLowerCase()));
	if (unknown.length > 0) {
		throw badRequest(
			`Not in the map library: ${named(unknown)}. Add it under Servers > Maps first.`
		);
	}
	const names = new Set(
		maps.map((map) => nameOf.get(map.toLowerCase()) ?? map)
	);
	for (const name of names) {
		const held = heldMap(name);
		if (held) {
			throw badRequest(heldMapMessage(held));
		}
		if (!isPoolMap(name)) {
			throw badRequest(`${name} cannot go in a map pool. ${POOL_MAP_HINT}`);
		}
	}
	return [...names];
}

/** What a week gets: staff's map, or the one it picks by itself. */
async function choiceFor(week: string, map: string | null, now: Date) {
	if (map !== null) {
		const [name] = await libraryNames([map]);
		return { by: "staff" as const, map: name ?? map };
	}
	if (week !== utcWeek(now)) {
		// It picks when it starts.
		return null;
	}
	const next = await pickByItself(week, now);
	if (!next) {
		throw badRequest(
			"No map fits by itself right now. Add maps to the list first, or pick another map."
		);
	}
	return { by: "list" as const, map: next };
}

type Choice = Awaited<ReturnType<typeof choiceFor>>;

/** Whether the week has this pick already. One the week made itself stays. */
function samePick(
	before: MapWeekRow | null,
	choice: Choice,
	map: string | null
): boolean {
	if (!choice) {
		return !before;
	}
	return (
		before?.by === choice.by && (map === null || before.map === choice.map)
	);
}

/**
 * Staff pick the map of a week; `map: null` leaves the week to the list. `was`
 * is the map the page showed for it, null for none, and left out by a page from
 * before it was sent.
 */
export async function setWeekMap(
	{ map, was, week }: { map: string | null; was?: string | null; week: string },
	log: LogSave,
	now = new Date()
): Promise<StaffMapWeek> {
	if (!mapWeeksToPick(now).includes(week)) {
		throw badRequest(`Pick this week or one of the next ${MAP_WEEKS_AHEAD}.`);
	}
	const choice = await choiceFor(week, map, now);
	await withTransaction(async (session) => {
		const before = await MapWeekModel.findById(week)
			.session(session)
			.lean<MapWeekRow>();
		if (samePick(before, choice, map)) {
			return;
		}
		if (was !== undefined && (before?.map ?? null) !== was) {
			throw new HttpError(
				409,
				MAP_WEEK_CHANGED.code,
				"This week has another map since you opened the page. Look again and save once more."
			);
		}
		if (choice) {
			const other = before?.map !== choice.map;
			await MapWeekModel.updateOne(
				{ _id: week },
				{
					// Another map: what servers said about the old one is worth nothing.
					$set: other ? { ...choice, checks: [] } : choice,
					$setOnInsert: other ? { pools: [] } : { checks: [], pools: [] },
				},
				{ session, upsert: true }
			);
		} else {
			await MapWeekModel.deleteOne({ _id: week }, { session });
		}
		const old = before ? ` (was ${before.map})` : "";
		await log(
			map === null
				? `left the map of the week of ${week} to the list${old}`
				: `set the map of the week of ${week} to ${choice?.map ?? map}${old}`,
			session
		);
	});
	return staffMapWeek(now);
}

const saveSettings = (
	set: { list: string[] } | { live: boolean },
	session: mongoose.ClientSession
) =>
	MapWeekSettingsModel.updateOne(
		{ key: MAP_WEEK_SETTINGS_KEY },
		{ $set: set },
		{ session, upsert: true }
	);

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
	a.join("\n") === b.join("\n");

/**
 * The maps the weeks go through; the running week keeps its map. `was` is the
 * list the change started from: a save from an old page would undo others. A
 * page from before it was sent has none, and its save counts.
 */
export async function setWeekList(
	{ maps, was }: { maps: string[]; was?: string[] },
	log: LogSave,
	now = new Date()
): Promise<StaffMapWeek> {
	const list = await libraryNames(maps);
	await withTransaction(async (session) => {
		const before = await mapWeekSettings(session);
		if (was && !sameList(before.list, was)) {
			throw new HttpError(
				409,
				MAP_WEEK_LIST_CHANGED.code,
				"Somebody changed the list for the map of the week. Look again and save once more."
			);
		}
		if (sameList(before.list, list)) {
			return;
		}
		await saveSettings({ list }, session);
		await log(
			list.length > 0
				? `saved the list for the map of the week with ${list.length} map(s): ${named(list)}`
				: "emptied the list for the map of the week",
			session
		);
	});
	return staffMapWeek(now);
}

/** Whether the map pools get the map of the week. */
export async function setWeekLive(
	live: boolean,
	log: LogSave,
	now = new Date()
): Promise<StaffMapWeek> {
	if ((await mapWeekSettings()).live !== live) {
		await withTransaction(async (session) => {
			await saveSettings({ live }, session);
			await log(
				live
					? "switched on: map pools get the map of the week"
					: "switched off: map pools no longer get the map of the week",
				session
			);
		});
	}
	return staffMapWeek(now);
}
