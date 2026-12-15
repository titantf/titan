// Player-count samples across their two tiers, read as one source:
// - server_stats: raw samples (one per server per 5-minute slot), kept
//   RAW_SAMPLE_DAYS, then deleted once rolled up (./sample-rollup.ts);
// - server_stat_hours: hourly rollups (sums, maxima, sample counts), kept for
//   good.
// Raw rows win wherever they still exist: rollups are read only for the hours
// before the oldest raw row, so nothing is counted twice and a reader gets
// the same sums, maxima and averages before and after the raw rows go.
// Event logs (joins, leaves, chat, notifications) are not samples and are
// never rolled up: profiles show them row by row.
import { type mongoose, ServerStatHourModel, ServerStatModel } from "@hype/db";

/** Raw samples are kept this long (the longest raw-only reader looks back 30 days). */
export const RAW_SAMPLE_DAYS = 35;

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** No raw rows at all: every hour comes from the rollups. */
const NEVER = new Date(8.64e15);

export const hourStart = (ms: number): Date =>
	new Date(Math.floor(ms / HOUR_MS) * HOUR_MS);

/** Raw samples older than this are past their keep period (rolled up, then deleted). */
export const rawSampleCutoff = (now: Date): Date =>
	hourStart(now.getTime() - RAW_SAMPLE_DAYS * DAY_MS);

/** The UTC hour of the oldest raw sample: rollups cover the hours before it. */
export async function rawSamplesFrom(): Promise<Date> {
	const oldest = await ServerStatModel.findOne({}, { date: 1 })
		.sort({ date: 1 })
		.lean();
	return oldest ? hourStart(oldest.date.getTime()) : NEVER;
}

const num = (field: string) => ({ $ifNull: [field, 0] });
const HUMANS = { $subtract: [num("$players"), num("$bots")] };

/** The fields of one sample row, raw or rolled up. */
export const SAMPLE_FIELDS = {
	botsMax: 1,
	botsSum: 1,
	humansMax: 1,
	humansPosSum: 1,
	humansSum: 1,
	ip: 1,
	map: 1,
	n: 1,
	playersMax: 1,
	playersSum: 1,
} as const;

/** One raw sample in the shape of a rollup row (a rollup of one sample). */
export const RAW_AS_ROLLUP = {
	_id: 0,
	botsMax: num("$bots"),
	botsSum: num("$bots"),
	date: 1,
	humansMax: HUMANS,
	humansPosSum: { $max: [0, HUMANS] },
	humansSum: HUMANS,
	ip: 1,
	map: 1,
	n: { $literal: 1 },
	playersMax: num("$players"),
	playersSum: num("$players"),
};

/** The group accumulators that roll samples (raw or rolled up) into one row. */
export const ROLLUP_GROUP = {
	botsMax: { $max: "$botsMax" },
	botsSum: { $sum: "$botsSum" },
	humansMax: { $max: "$humansMax" },
	humansPosSum: { $sum: "$humansPosSum" },
	humansSum: { $sum: "$humansSum" },
	n: { $sum: "$n" },
	playersMax: { $max: "$playersMax" },
	playersSum: { $sum: "$playersSum" },
};

/** Raw rows as rollup-shaped rows (the rollup job groups these by hour). */
export const RAW_AS_ROLLUP_STAGE = { $project: RAW_AS_ROLLUP };

export interface SampleFilter {
	/** From this time on (inclusive). A rollup hour counts when it starts here or later. */
	from?: Date;
	ip?: unknown;
	map?: unknown;
	/** Before this time (exclusive). */
	to?: Date;
}

const range = (from?: Date, to?: Date) => ({
	...(from ? { $gte: from } : {}),
	...(to ? { $lt: to } : {}),
});

/** Stages that yield every sample matching `filter` once, from both tiers. */
export async function samplePipeline(
	filter: SampleFilter
): Promise<mongoose.PipelineStage[]> {
	const rawFrom = await rawSamplesFrom();
	const keys = {
		...(filter.ip === undefined ? {} : { ip: filter.ip }),
		...(filter.map === undefined ? {} : { map: filter.map }),
	};
	const rolledTo =
		filter.to && filter.to.getTime() < rawFrom.getTime() ? filter.to : rawFrom;
	const rawFromOrLater =
		filter.from && filter.from.getTime() > rawFrom.getTime()
			? filter.from
			: rawFrom;
	return [
		{ $match: { ...keys, hour: range(filter.from, rolledTo) } },
		{ $project: { _id: 0, date: "$hour", ...SAMPLE_FIELDS } },
		{
			$unionWith: {
				coll: ServerStatModel.collection.collectionName,
				pipeline: [
					{ $match: { ...keys, date: range(rawFromOrLater, filter.to) } },
					RAW_AS_ROLLUP_STAGE,
				],
			},
		},
	];
}

/**
 * Aggregate the samples matching `filter` (both tiers). Rows have `date`
 * (the sample time, or the hour start of a rollup) and the SAMPLE_FIELDS:
 * use sums and maxima (`humansMax`, `humansSum / n`), never `$avg`.
 */
export async function aggregateSamples<T>(
	filter: SampleFilter,
	stages: mongoose.PipelineStage[]
): Promise<T[]> {
	return ServerStatHourModel.aggregate<T>([
		...(await samplePipeline(filter)),
		...stages,
	] as mongoose.PipelineStage[]);
}
