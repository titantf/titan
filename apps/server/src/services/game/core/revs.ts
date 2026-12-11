// Section revs (ARCHITECTURE.md §7.2). A rev is the MongoDB cluster time of the
// commit that changed a section, as a fixed-width string
// `<10-digit seconds><6-digit increment>` the plugin compares with strcmp.
// `GamePlayerRev` is only ever raised with `$max`, so the handler bump after a
// game event and the change-stream bump for the same commit collapse.
// The change-stream watcher that bumps revs for website writes lives in
// ./rev-watcher.ts.
import { GamePlayerRevModel } from "@hype/db";

import { isDuplicateKey } from "./errors";

export const ZERO_REV = "0000000000000000";

/** The rev string of a cluster time (the increment capped at six digits). */
const formatRev = (seconds: number, inc: number): string =>
	`${String(seconds).padStart(10, "0")}${String(Math.min(inc, 999_999)).padStart(6, "0")}`;

interface TimestampLike {
	getHighBitsUnsigned?: () => number;
	getLowBitsUnsigned?: () => number;
	high?: number;
	i?: number;
	low?: number;
	t?: number;
}

/** BSON Timestamp (cluster/operation time) → rev string. */
export function revFromTimestamp(ts: unknown): string | null {
	if (!ts || typeof ts !== "object") {
		return null;
	}
	const t = ts as TimestampLike;
	const seconds =
		typeof t.getHighBitsUnsigned === "function"
			? t.getHighBitsUnsigned()
			: (t.t ?? t.high);
	const inc =
		typeof t.getLowBitsUnsigned === "function"
			? t.getLowBitsUnsigned()
			: (t.i ?? t.low);
	if (typeof seconds !== "number" || typeof inc !== "number") {
		return null;
	}
	return formatRev(seconds, inc);
}

/** Fallback rev from the wall clock (no cluster time available). */
export const revFromDate = (d: Date) =>
	formatRev(Math.floor(d.getTime() / 1000), 0);

/** The `$max` of `GamePlayerRev` for `[section, rev]` pairs. */
function revsMax(
	entries: Iterable<readonly [string, string]>
): Record<string, string> {
	const max: Record<string, string> = {};
	for (const [section, rev] of entries) {
		max[`revs.${section}`] = rev;
	}
	return max;
}

/** Whether every write error of a bulk write is a duplicate key (a lost upsert race). */
function hasDuplicateWriteErrors(error: unknown): boolean {
	if (typeof error !== "object" || error === null) {
		return false;
	}
	const { writeErrors } = error as { writeErrors?: { code?: number }[] };
	return (
		Array.isArray(writeErrors) &&
		writeErrors.length > 0 &&
		writeErrors.every((e) => e.code === 11_000)
	);
}

/** Raise the revs of `sections` for a player to at least `rev`. */
export async function bumpRevs(
	steamId: string,
	sections: readonly string[],
	rev: string
): Promise<void> {
	if (sections.length === 0) {
		return;
	}
	const max = revsMax(sections.map((s) => [s, rev] as const));
	await GamePlayerRevModel.updateOne(
		{ steamId },
		{ $max: max, $setOnInsert: { steamId } },
		{ upsert: true }
	).catch(async (error: unknown) => {
		// Concurrent upsert of a new player: retry once as an update.
		if (isDuplicateKey(error)) {
			await GamePlayerRevModel.updateOne({ steamId }, { $max: max });
			return;
		}
		throw error;
	});
}

/** One `$max` upsert per player; a lost upsert race is retried as an update. */
export async function bulkBumpRevs(
	bumps: Map<string, Map<string, string>>
): Promise<void> {
	if (bumps.size === 0) {
		return;
	}
	const ops = [...bumps].map(([steamId, revs]) => ({
		max: revsMax(revs),
		steamId,
	}));
	try {
		await GamePlayerRevModel.bulkWrite(
			ops.map(({ max, steamId }) => ({
				updateOne: {
					filter: { steamId },
					update: { $max: max, $setOnInsert: { steamId } },
					upsert: true,
				},
			})),
			{ ordered: false }
		);
	} catch (error) {
		if (!(isDuplicateKey(error) || hasDuplicateWriteErrors(error))) {
			throw error;
		}
		await GamePlayerRevModel.bulkWrite(
			ops.map(({ max, steamId }) => ({
				updateOne: { filter: { steamId }, update: { $max: max } },
			})),
			{ ordered: false }
		);
	}
}

/** Revs of several players (`{ steamId: { section: rev } }`). */
export async function getRevs(
	steamIds: readonly string[]
): Promise<Record<string, Record<string, string>>> {
	const docs = await GamePlayerRevModel.find({ steamId: { $in: steamIds } })
		.select("steamId revs")
		.lean<{ revs?: Record<string, string>; steamId: string }[]>();
	const out: Record<string, Record<string, string>> = {};
	for (const d of docs) {
		out[d.steamId] = { ...(d.revs ?? {}) };
	}
	return out;
}
