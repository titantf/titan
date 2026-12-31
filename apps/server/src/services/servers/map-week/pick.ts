// Which map is the map of the week (titantf/titan#377). It is stored once per
// week, so it stays the same until Monday 00:00 UTC. A map staff picked for the
// week wins; otherwise the next one of staff's list, and with an empty list the
// community maps our servers have in rotation. A map that can no longer be
// shown gives its week to another one.
import { heldMap } from "@hype/contracts/held-maps";
import type { MapSummary } from "@hype/contracts/maps";
import { sortMapList } from "@hype/contracts/maps-list";
import {
	groupMapVersions,
	splitMapVersion,
} from "@hype/contracts/maps-versions";
import { isPoolMap } from "@hype/contracts/staff-map-pools";
import { utcWeek } from "@hype/contracts/utc-day";
import {
	MAP_WEEK_SETTINGS_KEY,
	MapWeekModel,
	type MapWeekRow,
	MapWeekSettingsModel,
	type mongoose,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { type LogActor, logStaffAction } from "../../admin/logs";
import { loadCatalog } from "../../maps/catalog";
import { allMapSummaries } from "../../maps/list";
import { isStockMap } from "../map-adds/stock-maps";
import { weekVersion } from "./card";

/** Who the staff log names for what the job does. */
export const MAP_WEEK_ACTOR: LogActor = { id: null, name: "Map of the week" };

export interface MapWeekSettings {
	list: string[];
	live: boolean;
}

/** Before staff saved anything: no list, and pools are left alone. */
export async function mapWeekSettings(
	session?: mongoose.ClientSession
): Promise<MapWeekSettings> {
	const doc = await MapWeekSettingsModel.findOne({
		key: MAP_WEEK_SETTINGS_KEY,
	})
		.session(session ?? null)
		.lean<Partial<MapWeekSettings>>();
	return { list: doc?.list ?? [], live: doc?.live === true };
}

export const readWeek = (week: string): Promise<MapWeekRow | null> =>
	MapWeekModel.findById(week).lean<MapWeekRow>().exec();

const mayPlay = (map: string): boolean => isPoolMap(map) && !heldMap(map);

type Card = Pick<
	MapSummary,
	"cover" | "last30" | "name" | "rotationServers" | "title"
>;

/**
 * The maps the weeks go through, first one first: staff's list, each map in the
 * version that counts now, or without one the community maps in rotation that
 * have a picture, most played first.
 */
export function weekCandidates(
	list: readonly string[],
	cards: readonly MapSummary[]
): string[] {
	const families = groupMapVersions(cards);
	const own = list
		.flatMap((map) => weekVersion(families, map) ?? [])
		.filter(mayPlay);
	if (own.length > 0) {
		return own;
	}
	const fits = (card: Card) =>
		card.rotationServers > 0 &&
		card.cover !== null &&
		mayPlay(card.name) &&
		!isStockMap(card.name.toLowerCase());
	return sortMapList(cards.filter(fits), "played").map((card) => card.name);
}

/**
 * The next map: the first one that was never the map of the week, else the one
 * it was longest ago. `lastWeek` has the last week of each map name; the
 * versions of a map count as one map.
 */
export function nextPick(
	candidates: readonly string[],
	lastWeek: ReadonlyMap<string, string>
): string | null {
	const baseOf = (map: string) => splitMapVersion(map).base;
	const last = new Map<string, string>();
	for (const [map, week] of lastWeek) {
		const base = baseOf(map);
		if (week > (last.get(base) ?? "")) {
			last.set(base, week);
		}
	}
	const weekOf = (map: string) => last.get(baseOf(map)) ?? "";
	const [first] = candidates.toSorted((a, b) =>
		weekOf(a).localeCompare(weekOf(b))
	);
	return first ?? null;
}

/** What `week` gets when no person picks for it; null when no map fits. */
export async function pickByItself(
	week: string,
	now: Date
): Promise<string | null> {
	const [{ list }, cards, others] = await Promise.all([
		mapWeekSettings(),
		allMapSummaries(now),
		// Coming weeks too: a map staff picked for one of them waits for it.
		MapWeekModel.find({ _id: { $ne: week } })
			.sort({ _id: 1 })
			.select("map")
			.lean<Pick<MapWeekRow, "_id" | "map">[]>(),
	]);
	return nextPick(
		weekCandidates(list, cards),
		new Map(others.map(({ _id, map }) => [map.toLowerCase(), _id]))
	);
}

/**
 * The stored week, with another map when its own cannot be shown any more: put
 * on hold, or deleted, after it was picked. Its newer version comes first, then
 * the map the week picks by itself.
 */
async function withMapToShow(
	stored: MapWeekRow,
	now: Date
): Promise<MapWeekRow | null> {
	const isStored = ({ name }: { name: string }) =>
		name.toLowerCase() === stored.map.toLowerCase();
	const held = heldMap(stored.map) !== null;
	if (!held && (await loadCatalog()).some(isStored)) {
		return stored;
	}
	const cards = await allMapSummaries(now);
	if (!held && cards.some(isStored)) {
		// The cards are from before it was deleted: the next run has new ones.
		return stored;
	}
	const version = weekVersion(groupMapVersions(cards), stored.map);
	const pick =
		version && mayPlay(version)
			? { by: stored.by, map: version }
			: { by: "list" as const, map: await pickByItself(stored._id, now) };
	const { map } = pick;
	if (!map) {
		return stored;
	}
	await withTransaction(async (session) => {
		const { matchedCount } = await MapWeekModel.updateOne(
			{ _id: stored._id, map: stored.map },
			{ $set: { by: pick.by, checks: [], map } },
			{ session }
		);
		if (matchedCount > 0) {
			const why = held ? "is on hold" : "is not in the map library any more";
			await logStaffAction(
				MAP_WEEK_ACTOR,
				`set the map of the week of ${stored._id} to ${map}: ${stored.map} ${why}`,
				{ session }
			);
		}
	});
	return readWeek(stored._id);
}

/** This week's row, made now when the week has none yet. */
export async function fillWeek(now: Date): Promise<MapWeekRow | null> {
	const week = utcWeek(now);
	const stored = await readWeek(week);
	if (stored) {
		return withMapToShow(stored, now);
	}
	const map = await pickByItself(week, now);
	if (!map) {
		return null;
	}
	try {
		await MapWeekModel.updateOne(
			{ _id: week },
			{ $setOnInsert: { by: "list", checks: [], map, pools: [] } },
			{ upsert: true }
		);
	} catch (error) {
		// Staff picked one at the same moment: theirs is the map.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
	return readWeek(week);
}
