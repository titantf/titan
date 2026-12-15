// Downsampling of the player-count samples (the usual metrics practice:
// raw for recent detail, hourly rollups for history):
// 1. every completed UTC hour of `server_stats` is rolled up into
//    `server_stat_hours` (per server address, hour and map: sample count,
//    sums and maxima of players, bots and humans);
// 2. raw samples older than RAW_SAMPLE_DAYS are deleted, one UTC day at a
//    time, only after that day is rolled up again and its rollup counts every
//    raw row of the day.
// Readers see both tiers as one (./samples.ts), so the stats pages show the
// same numbers before and after.
//
// Only `server_stats` is ever compressed. Event logs are kept row by row:
// joins and leaves (players see them in their profile history), chat lines,
// notifications and play time. RETENTION_MODE gates step 2 like the retention
// sweep: "off" rolls up only, "count" counts what would go, "delete" deletes.
import { ServerStatHourModel, ServerStatModel } from "@hype/db";

import type { RetentionMode } from "../retention/switch";
import {
	pauseBetweenBatches,
	RETENTION_BATCH_PAUSE_MS,
	RETENTION_MAX_DELETES_PER_RUN,
} from "../retention/switch";
import {
	DAY_MS,
	HOUR_MS,
	hourStart,
	RAW_AS_ROLLUP,
	ROLLUP_GROUP,
	rawSampleCutoff,
	rawSamplesFrom,
} from "./samples";

/** The one collection compression deletes from. */
export const COMPRESSED_COLLECTION = "server_stats";

/**
 * Never rolled up or deleted by compression: event logs that players see row
 * by row (join and leave history on profiles, chat) or that the stats count
 * one by one.
 */
export const NEVER_COMPRESSED = [
	"chat_messages",
	"notifications",
	"server_connects",
	"server_disconnects",
	"server_playtimes",
] as const;

/** Each run also re-rolls the last hours already rolled up (late or replayed samples). */
export const RECOMPUTE_HOURS = 6;

const WRITE_BATCH = 1000;

let indexesReady: Promise<unknown> | null = null;
/** The rollup's unique (ip, hour, map) index, created once per process. */
const ensureIndexes = () => {
	indexesReady ??= ServerStatHourModel.createIndexes().catch((err) => {
		indexesReady = null;
		throw err;
	});
	return indexesReady;
};

interface RolledHour {
	_id: { hour: Date; ip: string; map: string };
	botsMax: number;
	botsSum: number;
	humansMax: number;
	humansPosSum: number;
	humansSum: number;
	n: number;
	playersMax: number;
	playersSum: number;
	serverId?: unknown;
}

/**
 * Recompute the rollup rows of every hour in [from, to) from the raw
 * samples (replacing what is there). Idempotent. Returns the rows written.
 */
export async function rollupSampleHours(from: Date, to: Date): Promise<number> {
	if (from.getTime() >= to.getTime()) {
		return 0;
	}
	await ensureIndexes();
	const rows = await ServerStatModel.aggregate<RolledHour>([
		{ $match: { date: { $gte: from, $lt: to } } },
		{ $project: { ...RAW_AS_ROLLUP, serverId: 1 } },
		{
			$group: {
				_id: {
					hour: { $dateTrunc: { date: "$date", unit: "hour" } },
					ip: "$ip",
					map: { $ifNull: ["$map", ""] },
				},
				...ROLLUP_GROUP,
				serverId: { $max: "$serverId" },
			},
		},
	]);
	for (let i = 0; i < rows.length; i += WRITE_BATCH) {
		// biome-ignore lint/performance/noAwaitInLoops: one batch at a time bounds the write size
		await ServerStatHourModel.bulkWrite(
			rows.slice(i, i + WRITE_BATCH).map(({ _id, serverId, ...sums }) => ({
				replaceOne: {
					filter: { hour: _id.hour, ip: _id.ip, map: _id.map },
					replacement: {
						...sums,
						hour: _id.hour,
						ip: _id.ip,
						map: _id.map,
						...(serverId ? { serverId } : {}),
					},
					upsert: true,
				},
			})) as Parameters<typeof ServerStatHourModel.bulkWrite>[0],
			{ ordered: false }
		);
	}
	return rows.length;
}

/** Samples the rollup rows of [from, to) account for. */
async function rolledSamples(from: Date, to: Date): Promise<number> {
	const [row] = await ServerStatHourModel.aggregate<{ n: number }>([
		{ $match: { hour: { $gte: from, $lt: to } } },
		{ $group: { _id: null, n: { $sum: "$n" } } },
	]);
	return row?.n ?? 0;
}

export interface CompressionOptions {
	log?: (message: string, data?: Record<string, unknown>) => void;
	/** Most raw rows one run deletes (tests lower it; never above the retention cap). */
	maxDeletes?: number;
	mode: RetentionMode;
	now?: Date;
	pauseMs?: number;
	signal?: AbortSignal;
}

export interface CompressionResult {
	/** Raw rows deleted ("delete") or that would be ("count"). */
	deleted: number;
	/** Days whose rollup did not match their raw rows: left raw. */
	mismatched: number;
	mode: RetentionMode;
	/** Rollup rows written. */
	rolled: number;
}

/** Roll up the completed hours, then delete raw samples past their keep period. */
export async function runSampleCompression(
	options: CompressionOptions
): Promise<CompressionResult> {
	const now = options.now ?? new Date();
	const log = options.log ?? (() => undefined);
	const result: CompressionResult = {
		deleted: 0,
		mismatched: 0,
		mode: options.mode,
		rolled: 0,
	};
	const rawFrom = await rawSamplesFrom();
	const currentHour = hourStart(now.getTime());
	if (rawFrom.getTime() >= currentHour.getTime()) {
		return result;
	}
	const last = await ServerStatHourModel.findOne({}, { hour: 1 })
		.sort({ hour: -1 })
		.lean();
	const rollFrom = last
		? new Date(
				Math.max(
					last.hour.getTime() - RECOMPUTE_HOURS * HOUR_MS,
					rawFrom.getTime()
				)
			)
		: rawFrom;
	result.rolled += await rollupSampleHours(rollFrom, currentHour);
	if (options.mode === "off") {
		return result;
	}
	const cutoff = rawSampleCutoff(now);
	const cap = Math.min(
		options.maxDeletes ?? RETENTION_MAX_DELETES_PER_RUN,
		RETENTION_MAX_DELETES_PER_RUN
	);
	for (
		let start = rawFrom;
		start.getTime() < cutoff.getTime() &&
		(options.mode === "count" || result.deleted < cap);
		start = new Date(start.getTime() + DAY_MS)
	) {
		if (options.signal?.aborted) {
			break;
		}
		const end = new Date(Math.min(start.getTime() + DAY_MS, cutoff.getTime()));
		// biome-ignore lint/performance/noAwaitInLoops: one day at a time, so a run stops at its delete cap or signal
		result.rolled += await rollupSampleHours(start, end);
		const window = { date: { $gte: start, $lt: end } };
		const [raw, rolled] = await Promise.all([
			ServerStatModel.countDocuments(window),
			rolledSamples(start, end),
		]);
		if (raw !== rolled) {
			result.mismatched += 1;
			log("sample compression: rollup does not match the raw rows, kept", {
				from: start.toISOString(),
				raw,
				rolled,
			});
			break;
		}
		if (options.mode === "count") {
			result.deleted += raw;
			continue;
		}
		const { deletedCount } = await ServerStatModel.deleteMany(window);
		result.deleted += deletedCount;
		await pauseBetweenBatches(options.pauseMs ?? RETENTION_BATCH_PAUSE_MS);
	}
	log("sample compression", { ...result });
	return result;
}
