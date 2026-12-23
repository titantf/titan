// What the map list is built from besides the play numbers (./list-stats):
// the map library (new_maps: staff add maps there), each map's record in the
// map database (title and mode overrides, creators, rating totals, cover
// picture) and the live servers.

import type { MapCreator, MapShot } from "@hype/contracts/maps";
import { isMapMode, type MapMode } from "@hype/contracts/maps-limits";
import { bareMap, type ServerRotation } from "@hype/contracts/server-rotation";
import { MapEntryModel, MapShotModel, NewMapModel } from "@hype/db";
import type { Types } from "mongoose";

import { loadProfileCards } from "../core/user-cards";
import type { ServerView } from "../servers/live";
import { mapKey } from "./keys";
import { type RatingTotals, ratingTotals } from "./rating";

/** One map of the library. */
export interface LibraryMap {
	addedAt: Date;
	/** The library row's id (list cursors point at it). */
	id: string;
	/** BSP name as staff typed it. */
	name: string;
	/** Picture link staff pasted; "" when none. */
	thumbnailUrl: string;
}

/** A map with a page: `addedAt` is null when only a rotation names it. */
export interface KnownMap extends Omit<LibraryMap, "addedAt"> {
	addedAt: Date | null;
}

interface LibraryRow {
	_id: Types.ObjectId;
	addedAt?: Date | null;
	map: string;
	thumbnailUrl?: string | null;
}

/**
 * One map per BSP name, whatever its case: staff re-add a map for a new
 * version, and the newest row wins.
 */
export async function loadLibrary(): Promise<LibraryMap[]> {
	const rows = await NewMapModel.find(
		{},
		{ addedAt: 1, map: 1, thumbnailUrl: 1 }
	)
		.sort({ addedAt: -1, map: 1 })
		.lean<LibraryRow[]>();
	const seen = new Set<string>();
	const out: LibraryMap[] = [];
	for (const row of rows) {
		const key = mapKey(row.map);
		if (key && !seen.has(key)) {
			seen.add(key);
			out.push({
				addedAt: row.addedAt ?? row._id.getTimestamp(),
				id: String(row._id),
				name: row.map.trim(),
				thumbnailUrl: (row.thumbnailUrl ?? "").trim(),
			});
		}
	}
	return out;
}

/** What a map's record in the map database adds to its card. */
export interface MapEntryFacts {
	cover: MapShot | null;
	creators: MapCreator[];
	mode: MapMode | null;
	rating: RatingTotals;
	title: string | null;
}

interface EntryRow {
	coverId?: Types.ObjectId | null;
	creators?: { name: string; steamId?: string | null }[] | null;
	modeOverride?: string | null;
	name: string;
	rating?: { count?: number; distribution?: number[]; sum?: number } | null;
	titleOverride?: string | null;
}

export interface ShotRow {
	_id: Types.ObjectId;
	camera?: string | null;
	height: number;
	kind: MapShot["kind"];
	mapName: string;
	takenAt: Date;
	tint?: string | null;
	url: string;
	width: number;
}

export const toShot = (row: ShotRow): MapShot => ({
	camera: row.camera ?? null,
	height: row.height,
	id: String(row._id),
	kind: row.kind,
	takenAt: row.takenAt.toISOString(),
	tint: row.tint ?? null,
	url: row.url,
	width: row.width,
});

/** Approved pictures per map, newest first. */
export async function approvedShots(
	keys: string[]
): Promise<Map<string, ShotRow[]>> {
	const rows = await MapShotModel.find(
		{ mapName: { $in: keys }, status: "approved", url: { $gt: "" } },
		{
			camera: 1,
			height: 1,
			kind: 1,
			mapName: 1,
			takenAt: 1,
			tint: 1,
			url: 1,
			width: 1,
		}
	)
		.sort({ takenAt: -1 })
		.lean<ShotRow[]>();
	const byMap = new Map<string, ShotRow[]>();
	for (const row of rows) {
		const list = byMap.get(row.mapName) ?? [];
		list.push(row);
		byMap.set(row.mapName, list);
	}
	return byMap;
}

/** The chosen cover, else the newest approved picture. */
function coverOf(entry: EntryRow | undefined, shots: ShotRow[]) {
	const chosen = entry?.coverId
		? shots.find((s) => s._id.equals(entry.coverId ?? undefined))
		: undefined;
	const shot = chosen ?? shots[0];
	return shot ? toShot(shot) : null;
}

/** Creators with a link to their titan profile when they have one. */
async function creatorsOf(
	entries: readonly EntryRow[]
): Promise<Map<string, MapCreator[]>> {
	const steamIds = entries.flatMap((e) =>
		(e.creators ?? []).map((c) => c.steamId)
	);
	const profiles = await loadProfileCards(steamIds, { by: "steamId" });
	return new Map(
		entries.map((e) => [
			e.name,
			(e.creators ?? []).map((c) => ({
				name: c.name,
				profileUrl:
					c.steamId && profiles.has(c.steamId) ? `/u/${c.steamId}` : null,
				steamId: c.steamId ?? null,
			})),
		])
	);
}

/** Record facts per lower-case BSP name; maps without a record are absent. */
export async function loadEntryFacts(
	keys: string[]
): Promise<Map<string, MapEntryFacts>> {
	const [entries, shots] = await Promise.all([
		MapEntryModel.find(
			{ name: { $in: keys } },
			{
				coverId: 1,
				creators: 1,
				modeOverride: 1,
				name: 1,
				rating: 1,
				titleOverride: 1,
			}
		).lean<EntryRow[]>(),
		approvedShots(keys),
	]);
	const creators = await creatorsOf(entries);
	const out = new Map<string, MapEntryFacts>();
	for (const entry of entries) {
		const mode = entry.modeOverride ?? "";
		out.set(entry.name, {
			cover: coverOf(entry, shots.get(entry.name) ?? []),
			creators: creators.get(entry.name) ?? [],
			mode: isMapMode(mode) ? mode : null,
			rating: ratingTotals(entry.rating),
			title: entry.titleOverride?.trim() || null,
		});
	}
	// Pictures of maps that have no record yet still make their cover.
	for (const [key, list] of shots) {
		if (!out.has(key)) {
			out.set(key, {
				cover: coverOf(undefined, list),
				creators: [],
				mode: null,
				rating: ratingTotals(null),
				title: null,
			});
		}
	}
	return out;
}

/** Humans and live servers on a map right now. */
export interface LiveCounts {
	players: number;
	/** Servers with the map in their rotation (map pool). */
	rotation?: number;
	servers: number;
}

/**
 * Live counts per lower-case BSP name, from the server views, and how many
 * servers have each map in rotation.
 */
export function liveByMap(
	views: readonly Pick<ServerView, "state">[],
	rotations: Iterable<ServerRotation> = []
): Map<string, LiveCounts> {
	const out = new Map<string, LiveCounts>();
	const countsOf = (key: string) => {
		const counts = out.get(key) ?? { players: 0, rotation: 0, servers: 0 };
		out.set(key, counts);
		return counts;
	};
	for (const { state } of views) {
		if (state?.map) {
			const counts = countsOf(mapKey(bareMap(state.map)));
			counts.players += state.players;
			counts.servers += 1;
		}
	}
	for (const rotation of rotations) {
		const keys = new Set(
			rotation.groups.flatMap((group) => group.maps.map(mapKey))
		);
		for (const key of keys) {
			const counts = countsOf(key);
			counts.rotation = (counts.rotation ?? 0) + 1;
		}
	}
	return out;
}
