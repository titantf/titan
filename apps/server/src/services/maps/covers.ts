// The one answer to "what picture does this map have" (#1458), for every
// place that shows a map: the cover of its record in the map database (the
// chosen one, else the best kind, @hype/contracts/maps-cover), else the
// thumbnail of the map library. The same order as a map card (./list). A map
// with neither is absent, and the page draws its stock picture.

import { pickCover } from "@hype/contracts/maps-cover";
import { MapEntryModel, MapShotModel, NewMapModel } from "@hype/db";
import type { Types } from "mongoose";

import { cached } from "../stats/cache";
import { mapKey } from "./keys";

/** Staff picture edits show within a minute, as on the map list. */
const COVERS_TTL_MS = 60_000;
const WORKSHOP_ID = /\.ugc\d+$/;

export interface CoverSources {
	/** Records with a chosen cover. */
	chosen: readonly { coverId: string; name: string }[];
	/** Library rows, newest first. */
	library: readonly { map: string; thumbnailUrl?: string | null }[];
	/** Approved pictures, newest first. */
	shots: readonly {
		id: string;
		kind: string;
		mapName: string;
		url: string;
	}[];
}

/** Picture URL by map key (lower-case BSP name). */
export function pickCovers({
	chosen,
	library,
	shots,
}: CoverSources): Map<string, string> {
	const out = new Map<string, string>();
	const chosenId = new Map(chosen.map((c) => [mapKey(c.name), c.coverId]));
	const byMap = Map.groupBy(shots, (shot) => mapKey(shot.mapName));
	for (const [key, list] of byMap) {
		const cover = pickCover(list, chosenId.get(key));
		if (cover) {
			out.set(key, cover.url);
		}
	}
	const seen = new Set<string>();
	for (const row of library) {
		const key = mapKey(row.map);
		// The newest row of a name is the map's (./list-sources loadLibrary).
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		const url = row.thumbnailUrl?.trim();
		if (url && !out.has(key)) {
			out.set(key, url);
		}
	}
	return out;
}

/**
 * The cover of a map as a server names it: its own name, else without the
 * workshop folder and id ("workshop/pl_x.ugc123" is "pl_x"). Null when none.
 */
export function coverFor(
	covers: ReadonlyMap<string, string>,
	map: string
): string | null {
	const key = mapKey(map);
	const file = (key.split("/").pop() ?? "").replace(WORKSHOP_ID, "");
	return covers.get(key) ?? covers.get(file) ?? null;
}

async function loadCovers(): Promise<Map<string, string>> {
	const [entries, shots, library] = await Promise.all([
		MapEntryModel.find(
			{ coverId: { $ne: null } },
			{ coverId: 1, name: 1 }
		).lean<{ coverId: Types.ObjectId; name: string }[]>(),
		MapShotModel.find(
			{ status: "approved", url: { $gt: "" } },
			{ kind: 1, mapName: 1, url: 1 }
		)
			.sort({ takenAt: -1 })
			.lean<
				{ _id: Types.ObjectId; kind: string; mapName: string; url: string }[]
			>(),
		NewMapModel.find({}, { map: 1, thumbnailUrl: 1 })
			.sort({ addedAt: -1, map: 1 })
			.lean<{ map: string; thumbnailUrl?: string | null }[]>(),
	]);
	return pickCovers({
		chosen: entries.map((e) => ({
			coverId: String(e.coverId),
			name: e.name,
		})),
		library,
		shots: shots.map((s) => ({
			id: String(s._id),
			kind: s.kind,
			mapName: s.mapName,
			url: s.url,
		})),
	});
}

// Under the map list's prefix (MAP_LIST_CACHE, not imported: ./list reads the
// live servers, which read this), so clearing the list clears the covers too.
const COVERS_CACHE = "maps:list:covers";

/** Every map's picture, shared by the server list and /api/maps/covers. */
export const mapCovers = () => cached(COVERS_CACHE, COVERS_TTL_MS, loadCovers);
