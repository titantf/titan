// What the plugin keeps in sync from API responses: flattened string values,
// section revisions, the install's sequence floor and the live tuning. Batch,
// snapshot, revs, ping and bootstrap responses share these shapes.
import { z } from "zod";

import { LIMITS } from "./limits";

/**
 * Flattened values are always strings on the wire (numbers in decimal, booleans
 * "1"/"0") so SourcePawn can store them untyped in a StringMap.
 */
export const FlatValues = z.record(z.string(), z.string());
export type FlatValues = z.infer<typeof FlatValues>;

/** Rev of each section of one player (section name -> rev). */
export const SectionRevs = z.record(z.string(), z.string());

/** Section revs per player (steamId -> section name -> rev). */
export const PlayerSectionRevs = z.record(z.string(), SectionRevs);

/** Highest seq the API stored for an install. */
export const SeqFloor = z.number().int().min(0);

/** Live tuning the plugin applies from any response that carries it. */
export const ApiTuningSchema = z.object({
	counterFlushMs: z.number().int().min(10_000).max(30_000),
	flushIntervalMs: z.number().int().min(1000).max(60_000),
	maxBatch: z.number().int().min(1).max(LIMITS.maxEventsPerBatch),
	/** The API takes `lane: "press"` batches next to the main one (#3468). */
	pressLane: z.boolean(),
	revPollMs: z.number().int().min(5000).max(120_000),
});
export type ApiTuning = z.infer<typeof ApiTuningSchema>;

export const DEFAULT_TUNING: ApiTuning = {
	counterFlushMs: 15_000,
	flushIntervalMs: 5000,
	maxBatch: 100,
	pressLane: true,
	revPollMs: 20_000,
};
