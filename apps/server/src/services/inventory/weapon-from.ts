// Where a kept weapon dropped (#1652), from the map and mission file names it
// was stored with to the names players read. No file name leaves this file but
// as the address of a page that exists: the map's own page, and the mission's.
import type { WeaponFrom } from "@hype/contracts/item-details";
import { titleFromBsp } from "@hype/contracts/maps-list";
import { cleanServerName } from "@hype/contracts/server-name";
import { bareMap } from "@hype/contracts/server-rotation";

import { chatServerNames, savedServerName } from "../chat/server-names";
import { findMap } from "../maps/detail";
import { mapKey } from "../maps/keys";
import { toSummary } from "../maps/list";
import { workshopMapName } from "../servers/map-pools/workshop-names";
import { cached } from "../stats/cache";
import { nameFromFile } from "../stats/mission-names";
import { missionId, missionRecords } from "../stats/mission-records";

/** `weapon.from` as it is stored (services/game/items/weapons.ts). */
export interface StoredFrom {
	carrier?: string | null;
	map: string;
	mission?: string | null;
	serverName?: string | null;
	wave?: number | null;
}

type MapView = WeaponFrom["map"];
type MissionView = WeaponFrom["mission"];
type Records = Awaited<ReturnType<typeof missionRecords>>;

/** Staff rename a map or add its picture: shown within a minute. */
const MAP_TTL_MS = 60_000;
const WORKSHOP_ID = /^(?:workshop[_/])?(\d+)$/i;
const POP_FILE = /\.pop$/i;
const SPACE = /\s/;
/** What a robot without a name of its own is called. */
const NAMELESS = /^(?:tfbot$|#)/i;

const plainMap = (stored: string): string =>
	bareMap(workshopMapName(stored.trim()));

/** A map no list knows, in words. */
function readableMap(map: string): string {
	const id = WORKSHOP_ID.exec(map)?.[1];
	if (id) {
		return `Workshop map ${id}`;
	}
	const title = titleFromBsp(map);
	return title === map
		? (map.charAt(0).toUpperCase() + map.slice(1)).replaceAll("_", " ").trim()
		: title;
}

async function readMap(map: string): Promise<MapView> {
	const found = await findMap(map);
	if (!found) {
		return { name: null, picture: null, title: readableMap(map) };
	}
	const { cover, name, title } = toSummary(
		found.map,
		found.facts,
		undefined,
		undefined
	);
	return {
		name,
		picture: cover?.url ?? null,
		title: title === name ? readableMap(name) : title,
	};
}

/** A stored map as players see it: its title, and its page and picture if any. */
export function mapView(stored: string): Promise<MapView> {
	const map = plainMap(stored);
	return cached(`weapon-from:map:${mapKey(map)}`, MAP_TTL_MS, () =>
		readMap(map)
	).catch(() => ({ name: null, picture: null, title: readableMap(map) }));
}

/** The mission as its page calls it, or in words from its file name. */
function missionView(
	{ map: stored, mission }: StoredFrom,
	records: Records
): MissionView {
	const popfile = mission?.trim().replace(POP_FILE, "");
	if (!popfile) {
		return null;
	}
	const map = mapKey(plainMap(stored));
	const id = missionId({ map, popfile });
	const known = records.get(id);
	const fromFile = nameFromFile(map, id);
	// A map's own mission is called like the map's file: that is no name.
	if (id === map && (!known || known.name === fromFile)) {
		return null;
	}
	if (known) {
		return { id, name: known.name };
	}
	const name = SPACE.test(popfile) ? popfile : fromFile;
	return name ? { id: null, name } : null;
}

function carrierName(stored: string | null | undefined): string | null {
	const carrier = stored?.trim();
	return !carrier || NAMELESS.test(carrier) ? null : carrier;
}

/** Where each of these weapons dropped, in order; undefined when not known. */
export async function weaponsFrom(
	stored: readonly (StoredFrom | null | undefined)[]
): Promise<(WeaponFrom | undefined)[]> {
	const records: Records = stored.some((from) => from?.map && from.mission)
		? await missionRecords().catch(() => new Map())
		: new Map();
	const names = await chatServerNames();
	return await Promise.all(
		stored.map(async (from) =>
			from?.map
				? {
						carrier: carrierName(from.carrier),
						map: await mapView(from.map),
						mission: missionView(from, records),
						server:
							cleanServerName(savedServerName(names, from.serverName)) || null,
						wave: from.wave ?? null,
					}
				: undefined
		)
	);
}

/** Where one weapon dropped, or undefined for one kept before #1652. */
export const weaponFrom = async (
	stored: StoredFrom | null | undefined
): Promise<WeaponFrom | undefined> => (await weaponsFrom([stored]))[0];
