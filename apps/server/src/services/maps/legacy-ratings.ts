// One-off, idempotent import of the old site's map ratings (the in-game
// maprate plugin's `titan.map_ratings`: one row per player and map) into
// MapRating, keeping each map's totals (MapEntry.rating) in the same
// transaction, the way `rateMap` (./rating.ts) does.
//
// Input: the TSV export of docs/ops/game-servers.md §3,
//   mysql --batch --skip-column-names ... -e "SELECT steamid, map, rating, rated FROM map_ratings" > map_ratings.tsv
// (a header line `steamid map rating rated` is skipped; `NULL` and `\N` are
// empty). Map names are keyed like `mapKey`, Steam ids of any format become
// SteamID64, ratings outside 1..5 stars are dropped, `rated` is the day
// (UTC midnight). Of several rows of one player and map the newest counts.
//
// A player who already has a row for the map in hype keeps it (a rating
// made since cutover, the migration's copy, or a menu answer): nothing of it
// changes. Every row this import creates is marked with the raw fields
// `importSource: LEGACY_RATINGS_SOURCE` and `importStars`, so a second run
// skips it and `undoLegacyMapRatings` removes exactly those still holding
// the imported stars. With `dryRun` both make every check and write nothing.
//
//   cd apps/server && bun src/scripts/legacy-imports.ts map-ratings --target <url> --file map_ratings.tsv [--write] [--undo]
import { MapEntryModel, MapRatingModel, ProfileModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";
import { withTransaction } from "@hype/db/lib/tx";
import type { AnyBulkWriteOperation, ObjectId } from "mongodb";
import type { ClientSession } from "mongoose";

import { dayAt, mapKey } from "./keys";

/** `importSource` of every rating this import created (raw field). */
export const LEGACY_RATINGS_SOURCE = "legacy-map-ratings";

/** Ratings written per transaction. */
const CHUNK = 500;

const MAX_STARS = 5;
const DAY_RE = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}:\d{2}))?$/;
const CR_RE = /\r$/;

export interface LegacyRating {
	mapName: string;
	ratedAt: Date | null;
	stars: number;
	steamId: string;
}

export interface LegacyRatingsReport {
	/** rows created by an earlier run of this import (left as they are) */
	alreadyImported: number;
	/** rows created (dry run: that a real run would create now) */
	created: number;
	dryRun: boolean;
	/** later rows of the same player and map (the newest counts) */
	duplicates: number;
	/** players with a row for the map in hype already (kept) */
	existing: number;
	/** rows dropped, by reason */
	invalid: { map: number; stars: number; steamId: number };
	/** maps with at least one row created */
	maps: number;
	/** of `created`, on maps with no MapEntry (no totals to keep) */
	noMapEntry: number;
	/** data lines read */
	read: number;
	/** of `created`, of players hype has a profile for (userId set) */
	withUser: number;
}

const cell = (value: string | undefined): string => {
	const v = (value ?? "").trim();
	return v === "NULL" || v === "\\N" ? "" : v;
};

/** `rated`: a day (or day and time, UTC), else none. */
function ratedAt(value: string): Date | null {
	const m = DAY_RE.exec(value);
	if (!m?.[1] || m[1].startsWith("0000")) {
		return null;
	}
	const at = m[2] ? new Date(`${m[1]}T${m[2]}.000Z`) : dayAt(m[1]);
	return Number.isNaN(at.getTime()) ? null : at;
}

const newerThan = (a: LegacyRating, b: LegacyRating): boolean =>
	(a.ratedAt?.getTime() ?? 0) >= (b.ratedAt?.getTime() ?? 0);

/** The TSV export as ratings, one per player and map (counts in `report`). */
export function parseLegacyRatings(
	text: string,
	report: LegacyRatingsReport
): LegacyRating[] {
	const out = new Map<string, LegacyRating>();
	const lines = text.split("\n");
	for (const [i, raw] of lines.entries()) {
		const line = raw.replace(CR_RE, "");
		if (line.trim() === "") {
			continue;
		}
		const cols = line.split("\t");
		if (i === 0 && cols[0]?.trim().toLowerCase() === "steamid") {
			continue; // header
		}
		report.read += 1;
		const rating = parseRow(cols);
		if (typeof rating === "string") {
			report.invalid[rating] += 1;
			continue;
		}
		const key = `${rating.mapName}\t${rating.steamId}`;
		const held = out.get(key);
		if (held) {
			report.duplicates += 1;
		}
		if (!held || newerThan(rating, held)) {
			out.set(key, rating);
		}
	}
	return [...out.values()];
}

/** One data line, or why it is dropped. */
function parseRow(
	cols: string[]
): LegacyRating | keyof LegacyRatingsReport["invalid"] {
	const steamId = tryToSteamId64(cell(cols[0]) || null);
	const mapName = mapKey(cell(cols[1]));
	const stars = Number(cell(cols[2]) || Number.NaN);
	if (!steamId) {
		return "steamId";
	}
	if (mapName === "") {
		return "map";
	}
	if (!Number.isInteger(stars) || stars < 1 || stars > MAX_STARS) {
		return "stars";
	}
	return { mapName, ratedAt: ratedAt(cell(cols[3])), stars, steamId };
}

function emptyReport(dryRun: boolean): LegacyRatingsReport {
	return {
		alreadyImported: 0,
		created: 0,
		dryRun,
		duplicates: 0,
		existing: 0,
		invalid: { map: 0, stars: 0, steamId: 0 },
		maps: 0,
		noMapEntry: 0,
		read: 0,
		withUser: 0,
	};
}

/** `$inc` of a map's totals for ratings added (sign 1) or removed (-1). */
function totalsInc(stars: number[], sign: 1 | -1): Record<string, number> {
	const inc: Record<string, number> = {
		"rating.count": sign * stars.length,
		"rating.sum": sign * stars.reduce((a, b) => a + b, 0),
	};
	for (const s of stars) {
		const path = `rating.distribution.${s - 1}`;
		inc[path] = (inc[path] ?? 0) + sign;
	}
	return inc;
}

function chunks<T>(items: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) {
		out.push(items.slice(i, i + size));
	}
	return out;
}

interface RawRating {
	importSource?: unknown;
	steamId: string;
}

/** Import one chunk of one map in one transaction (dry run: count only). */
async function importChunk(
	mapName: string,
	ratings: LegacyRating[],
	users: Map<string, unknown>,
	report: LegacyRatingsReport,
	dryRun: boolean
): Promise<number> {
	const run = async (session: ClientSession | null) => {
		const have = await MapRatingModel.collection
			.find<RawRating>(
				{ mapName, steamId: { $in: ratings.map((r) => r.steamId) } },
				{
					projection: { importSource: 1, steamId: 1 },
					session: session ?? undefined,
				}
			)
			.toArray();
		const held = new Map(have.map((r) => [r.steamId, r.importSource]));
		const fresh = ratings.filter((r) => !held.has(r.steamId));
		const counts = { alreadyImported: 0, existing: 0 };
		for (const source of held.values()) {
			if (source === LEGACY_RATINGS_SOURCE) {
				counts.alreadyImported += 1;
			} else {
				counts.existing += 1;
			}
		}
		if (dryRun || !session || fresh.length === 0) {
			return { counts, created: fresh };
		}
		const now = new Date();
		const ops: AnyBulkWriteOperation[] = fresh.map((r) => ({
			updateOne: {
				filter: { mapName, steamId: r.steamId },
				update: {
					$setOnInsert: {
						createdAt: now,
						importSource: LEGACY_RATINGS_SOURCE,
						importStars: r.stars,
						mapName,
						prompt: "ask",
						promptAt: null,
						ratedAt: r.ratedAt,
						source: "game",
						stars: r.stars,
						steamId: r.steamId,
						updatedAt: now,
						userId: users.get(r.steamId) ?? null,
					},
				},
				upsert: true,
			},
		}));
		const res = await MapRatingModel.collection.bulkWrite(ops, {
			ordered: true,
			session,
		});
		// a row a player made meanwhile is kept: only the upserts count
		const created = Object.keys(res.upsertedIds).map(
			(i) => fresh[Number(i)] as LegacyRating
		);
		counts.existing += fresh.length - created.length;
		if (created.length > 0) {
			await MapEntryModel.updateOne(
				{ name: mapName },
				{
					$inc: totalsInc(
						created.map((r) => r.stars),
						1
					),
				},
				{ session }
			);
		}
		return { counts, created };
	};
	const out = dryRun ? await run(null) : await withTransaction(run);
	report.alreadyImported += out.counts.alreadyImported;
	report.existing += out.counts.existing;
	report.created += out.created.length;
	report.withUser += out.created.filter((r) => users.has(r.steamId)).length;
	return out.created.length;
}

/** Import the TSV export (see the file comment). */
export async function importLegacyMapRatings({
	dryRun = false,
	text,
}: {
	dryRun?: boolean;
	/** content of map_ratings.tsv */
	text: string;
}): Promise<LegacyRatingsReport> {
	const report = emptyReport(dryRun);
	const ratings = parseLegacyRatings(text, report);
	const byMap = new Map<string, LegacyRating[]>();
	for (const r of ratings) {
		byMap.set(r.mapName, [...(byMap.get(r.mapName) ?? []), r]);
	}
	const entries = new Set(
		(
			await MapEntryModel.find(
				{ name: { $in: [...byMap.keys()] } },
				{ name: 1 }
			).lean()
		).map((m) => m.name)
	);
	const users = new Map<string, unknown>();
	for (const ids of chunks([...new Set(ratings.map((r) => r.steamId))], 5000)) {
		// biome-ignore lint/performance/noAwaitInLoops: bounded batches, in order
		const profiles = await ProfileModel.find(
			{ steamId: { $in: ids } },
			{ steamId: 1, userId: 1 }
		).lean();
		for (const p of profiles) {
			if (p.steamId && p.userId) {
				users.set(p.steamId, p.userId);
			}
		}
	}
	for (const [mapName, list] of byMap) {
		let created = 0;
		for (const chunk of chunks(list, CHUNK)) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per chunk, in order
			created += await importChunk(mapName, chunk, users, report, dryRun);
		}
		if (created > 0) {
			report.maps += 1;
			if (!entries.has(mapName)) {
				report.noMapEntry += created;
			}
		}
	}
	return report;
}

export interface LegacyRatingsUndoReport {
	/** imported rows the player has re-rated since (kept, hype's now) */
	changed: number;
	/** imported rows deleted (dry run: that a real undo would delete) */
	deleted: number;
	dryRun: boolean;
	/** maps whose totals were lowered */
	maps: number;
}

interface ImportedRow {
	_id: ObjectId;
	importStars?: unknown;
	mapName: string;
	stars?: unknown;
}

/**
 * Remove every rating this import created that still holds the imported
 * stars, and take them out of the map's totals in the same transaction. A
 * row the player re-rated since stays (`changed`). A second undo finds
 * nothing.
 */
export async function undoLegacyMapRatings({
	dryRun = false,
}: {
	dryRun?: boolean;
} = {}): Promise<LegacyRatingsUndoReport> {
	const report: LegacyRatingsUndoReport = {
		changed: 0,
		deleted: 0,
		dryRun,
		maps: 0,
	};
	const rows = await MapRatingModel.collection
		.find<ImportedRow>(
			{ importSource: LEGACY_RATINGS_SOURCE },
			{ projection: { importStars: 1, mapName: 1, stars: 1 } }
		)
		.toArray();
	const byMap = new Map<string, ImportedRow[]>();
	for (const row of rows) {
		if (row.stars === row.importStars) {
			byMap.set(row.mapName, [...(byMap.get(row.mapName) ?? []), row]);
		} else {
			report.changed += 1;
		}
	}
	for (const [mapName, list] of byMap) {
		const before = report.deleted;
		for (const chunk of chunks(list, CHUNK)) {
			if (dryRun) {
				report.deleted += chunk.length;
				continue;
			}
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per chunk, in order
			report.deleted += await withTransaction(async (session) => {
				const ids = chunk.map((r) => r._id);
				// re-checked inside: a row re-rated meanwhile is kept
				const still = await MapRatingModel.collection
					.find<ImportedRow>(
						{
							_id: { $in: ids },
							$expr: { $eq: ["$stars", "$importStars"] },
							importSource: LEGACY_RATINGS_SOURCE,
						},
						{ projection: { stars: 1 }, session }
					)
					.toArray();
				if (still.length === 0) {
					return 0;
				}
				await MapRatingModel.collection.deleteMany(
					{ _id: { $in: still.map((r) => r._id) } },
					{ session }
				);
				await MapEntryModel.updateOne(
					{ name: mapName },
					{
						$inc: totalsInc(
							still.map((r) => Number(r.stars)),
							-1
						),
					},
					{ session }
				);
				return still.length;
			});
		}
		if (report.deleted > before) {
			report.maps += 1;
		}
	}
	return report;
}
