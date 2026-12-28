// Which map is the map of the week (titantf/titan#377). It is stored once per
// week, so it stays the same until Monday 00:00 UTC. A map staff picked for the
// week wins; otherwise the next one of staff's list, and with an empty list the
// community maps our servers have in rotation.
import { heldMap } from "@hype/contracts/held-maps";
import type { MapSummary } from "@hype/contracts/maps";
import { sortMapList } from "@hype/contracts/maps-list";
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

import { allMapSummaries } from "../../maps/list";
import { isStockMap } from "../map-adds/stock-maps";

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
 * The maps the weeks go through, first one first: staff's list, or without one
 * the community maps in rotation that have a picture, most played first.
 */
export function weekCandidates(
	list: readonly string[],
	cards: readonly MapSummary[]
): string[] {
	const nameOf = new Map(
		cards.map((card) => [card.name.toLowerCase(), card.name])
	);
	const own = list
		.flatMap((map) => nameOf.get(map.toLowerCase()) ?? [])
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
 * it was longest ago. `lastWeek` has lower-case names.
 */
export function nextPick(
	candidates: readonly string[],
	lastWeek: ReadonlyMap<string, string>
): string | null {
	const weekOf = (map: string) => lastWeek.get(map.toLowerCase()) ?? "";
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

/** This week's row, made now when the week has none yet. */
export async function fillWeek(now: Date): Promise<MapWeekRow | null> {
	const week = utcWeek(now);
	const stored = await readWeek(week);
	if (stored) {
		return stored;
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
