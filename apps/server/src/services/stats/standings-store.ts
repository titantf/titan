// The last count of the country standings, kept in the database. The count
// reads every profile (2.3 s on prod, #2599), and the memory it is cached in is
// gone at every release, so each release counted again although nothing had
// changed. A stored count that is young enough is used instead.
import type { CountryRow } from "@hype/contracts/stats";
import { StatisticsSnapshotModel } from "@hype/db";
import { log } from "evlog";

import { errorMessage } from "../../lib/errors";

/**
 * Key of the stored count in statistics_snapshots. Raise the number when
 * `CountryRow` changes, so a release never serves rows of the old shape.
 */
export const STANDINGS_SNAPSHOT_KEY = "leaderboard-countries-1";

/** The stored count, or null when there is none younger than `maxAgeMs`. */
async function heldStandings(maxAgeMs: number): Promise<CountryRow[] | null> {
	const held = await StatisticsSnapshotModel.findOne(
		{
			generatedAt: { $gt: new Date(Date.now() - maxAgeMs) },
			key: STANDINGS_SNAPSHOT_KEY,
		},
		{ data: 1 }
	).lean();
	return held ? (held.data as CountryRow[]) : null;
}

/** Keeps `rows`. The board is still shown when that fails. */
async function holdStandings(
	rows: CountryRow[],
	generatedAt: Date
): Promise<void> {
	// Without the fields that are not set: the database would keep them as null.
	const data = JSON.parse(JSON.stringify(rows)) as CountryRow[];
	const durationMs = Date.now() - generatedAt.getTime();
	try {
		await StatisticsSnapshotModel.updateOne(
			{ key: STANDINGS_SNAPSHOT_KEY },
			{ $set: { data, durationMs, generatedAt } },
			{ upsert: true }
		);
	} catch (error) {
		log.warn({ action: "standings.store.failed", error: errorMessage(error) });
	}
}

/** The stored count when it is younger than `maxAgeMs`, else a new one. */
export async function heldOrCounted(
	maxAgeMs: number,
	count: () => Promise<CountryRow[]>
): Promise<CountryRow[]> {
	const held = await heldStandings(maxAgeMs);
	if (held) {
		return held;
	}
	const started = new Date();
	const rows = await count();
	await holdStandings(rows, started);
	return rows;
}

/** Drops the stored count, so the next reader counts again. */
export async function dropHeldStandings(): Promise<void> {
	await StatisticsSnapshotModel.deleteOne({ key: STANDINGS_SNAPSHOT_KEY });
}
