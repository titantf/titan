// The old site's network-wide player counts (Sep 2021 on) into the hourly
// rollups (`server_stat_hours`), so the all-time player chart on /stats
// starts with the network. The migration (packages/migrate) imports raw only
// the last 400 days of the network-wide "all" row; every older row is whole
// in its archive `legacy_server_stat_hours` (one document per server, UTC
// hour and page of legacy ids, players `p` and bots `b` as parallel arrays),
// which no page reads. This step reads that archive: no MySQL, no file.
//
// Only the "all" rows. Per-server history is in `server_stat_daily` and play
// time per map in `map_days` already; a rollup row per server would count
// the maps' time twice. The imported rows carry the map "-", like the
// sampler's own "all" row.
//
// Only hours before hype's first own "all" sample, raw or rolled up, so no
// hour is counted twice and nothing of hype's changes. The old sampler ran
// every minute, hype's every five: maxima and averages (`humansSum / n`)
// compare, `humansPosSum` times the slot does not. Its one reader (the staff
// overview, services/admin/overview-series.ts) looks back 180 days at most.
//
// Until 3 May 2022 the old sampler's players counted everyone, bots included,
// from then on people only (LEGACY_PEOPLE_ONLY_FROM). A rollup row's players
// are everyone, and its readers take the bots off, so the bots are added back
// to the later samples; without that whole months fell below zero (#504).
//
// Idempotent: the row's (ip, hour, map) is the key and an imported hour is
// left as it is. Every row carries the raw field `importSource`, so
// `undoLegacyPlayerCounts` deletes exactly these. `dryRun` writes nothing.
//
//   cd apps/server && bun src/scripts/legacy-imports.ts player-counts --target <url> [--write] [--undo]
import { mongoose, ServerStatHourModel } from "@hype/db";
import type { AnyBulkWriteOperation } from "mongodb";

import { rawSamplesFrom } from "./samples";

/** Archive of every legacy `server_stat` row (packages/migrate). */
export const LEGACY_STAT_HOURS = "legacy_server_stat_hours";

/** `importSource` of every rollup row this import created (raw field). */
export const LEGACY_PLAYER_COUNTS_SOURCE = "legacy-player-counts";

/**
 * The first moment whose old samples hold people only: between the samples of
 * 07:17:11 (49 players, 23 of them bots) and 07:18:16 (21 players, 4 bots).
 * No sample before it has more bots than players, every week after it does.
 */
export const LEGACY_PEOPLE_ONLY_FROM = new Date("2022-05-03T07:18:00.000Z");

/** The network-wide row, as the old sampler and hype's spell it. */
const ALL_IPS = ["all", "All", "ALL"];
const KEY = { ip: "all", map: "-" } as const;

const WRITE_BATCH = 1000;

interface ArchiveHour {
	b?: (number | null)[];
	hour: Date;
	p?: (number | null)[];
	/** seconds into the hour */
	t?: (number | null)[];
}

interface HourSums {
	botsMax: number;
	botsSum: number;
	humansMax: number;
	humansPosSum: number;
	humansSum: number;
	n: number;
	playersMax: number;
	playersSum: number;
}

export interface PlayerCountsReport {
	/** hours imported by an earlier run (left as they are) */
	alreadyImported: number;
	/** hours created (dry run: that a real run would create now) */
	created: number;
	dryRun: boolean;
	/** first and last hour of the archive that is before hype's own samples */
	first: Date | null;
	last: Date | null;
	/** archive hours hype has its own samples for, or later (not imported) */
	newer: number;
	/** archive documents read */
	read: number;
	/** samples in the hours created */
	samples: number;
}

/** The hour hype's own samples start, raw or rolled up (the end of time without any). */
async function ownSamplesFrom(): Promise<number> {
	const [raw, rolled] = await Promise.all([
		rawSamplesFrom(),
		ServerStatHourModel.collection.findOne<{ hour: Date }>(
			{
				importSource: { $ne: LEGACY_PLAYER_COUNTS_SOURCE },
				ip: { $in: ALL_IPS },
			},
			{ projection: { hour: 1 }, sort: { hour: 1 } }
		),
	]);
	return Math.min(raw.getTime(), (rolled?.hour ?? raw).getTime());
}

/** Add one archive document's samples to its hour (null counts as 0, like the readers do). */
function addSamples(sums: HourSums | undefined, doc: ArchiveHour): HourSums {
	const out = sums ?? {
		botsMax: 0,
		botsSum: 0,
		humansMax: Number.NEGATIVE_INFINITY,
		humansPosSum: 0,
		humansSum: 0,
		n: 0,
		playersMax: 0,
		playersSum: 0,
	};
	for (const [i, p] of (doc.p ?? []).entries()) {
		const bots = doc.b?.[i] ?? 0;
		const at = doc.hour.getTime() + (doc.t?.[i] ?? 0) * 1000;
		const peopleOnly = at >= LEGACY_PEOPLE_ONLY_FROM.getTime();
		const players = (p ?? 0) + (peopleOnly ? bots : 0);
		const humans = players - bots;
		out.botsMax = Math.max(out.botsMax, bots);
		out.botsSum += bots;
		out.humansMax = Math.max(out.humansMax, humans);
		out.humansPosSum += Math.max(0, humans);
		out.humansSum += humans;
		out.n += 1;
		out.playersMax = Math.max(out.playersMax, players);
		out.playersSum += players;
	}
	return out;
}

/** Import (or with `dryRun`, count) the archived network-wide player counts. */
export async function importLegacyPlayerCounts({
	dryRun = false,
}: {
	dryRun?: boolean;
} = {}): Promise<PlayerCountsReport> {
	const report: PlayerCountsReport = {
		alreadyImported: 0,
		created: 0,
		dryRun,
		first: null,
		last: null,
		newer: 0,
		read: 0,
		samples: 0,
	};
	const before = await ownSamplesFrom();
	// an hour whose rows lie on two pages of legacy ids is two documents
	const hours = new Map<number, HourSums>();
	const newer = new Set<number>();
	const cursor = mongoose.connection
		.collection(LEGACY_STAT_HOURS)
		.find<ArchiveHour>(
			{ hour: { $type: "date" }, ip: { $in: ALL_IPS } },
			{ projection: { _id: 0, b: 1, hour: 1, p: 1, t: 1 } }
		);
	for await (const doc of cursor) {
		report.read += 1;
		const hour = doc.hour.getTime();
		if (hour >= before) {
			newer.add(hour);
		} else if (doc.p?.length) {
			hours.set(hour, addSamples(hours.get(hour), doc));
		}
	}
	report.newer = newer.size;
	const held = new Set(
		(
			await ServerStatHourModel.collection
				.find<{ hour: Date }>(
					{ ...KEY, importSource: LEGACY_PLAYER_COUNTS_SOURCE },
					{ projection: { hour: 1 } }
				)
				.toArray()
		).map((d) => d.hour.getTime())
	);
	const sorted = [...hours].sort(([a], [b]) => a - b);
	const [first] = sorted;
	const last = sorted.at(-1);
	report.first = first ? new Date(first[0]) : null;
	report.last = last ? new Date(last[0]) : null;
	const fresh = sorted.filter(([hour]) => !held.has(hour));
	report.alreadyImported = sorted.length - fresh.length;
	report.created = fresh.length;
	report.samples = fresh.reduce((total, [, sums]) => total + sums.n, 0);
	if (dryRun) {
		return report;
	}
	for (let i = 0; i < fresh.length; i += WRITE_BATCH) {
		const ops: AnyBulkWriteOperation[] = fresh
			.slice(i, i + WRITE_BATCH)
			.map(([hour, sums]) => ({
				updateOne: {
					filter: { ...KEY, hour: new Date(hour) },
					update: {
						$setOnInsert: {
							...sums,
							importSource: LEGACY_PLAYER_COUNTS_SOURCE,
						},
					},
					upsert: true,
				},
			}));
		// biome-ignore lint/performance/noAwaitInLoops: one batch at a time bounds the write size
		await ServerStatHourModel.collection.bulkWrite(ops, { ordered: false });
	}
	return report;
}

/** Delete every imported hour (or with `dryRun`, count them). */
export async function undoLegacyPlayerCounts({
	dryRun = false,
}: {
	dryRun?: boolean;
} = {}): Promise<{ deleted: number; dryRun: boolean }> {
	const imported = { importSource: LEGACY_PLAYER_COUNTS_SOURCE };
	if (dryRun) {
		return {
			deleted: await ServerStatHourModel.collection.countDocuments(imported),
			dryRun,
		};
	}
	const res = await ServerStatHourModel.collection.deleteMany(imported);
	return { deleted: res.deletedCount, dryRun };
}
