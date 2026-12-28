// Fixed-window counters in `GameRateWindow` (`key` + window start): the
// per-server event meter, the per-event rate limits and the per-day casino
// caps all count here. A window document expires on its own (TTL). The time
// units below size the windows and the game API's other row lifetimes.
import { GameRateWindowModel, type mongoose } from "@hype/db";

import { shortLivedWrite } from "../../../lib/short-lived-write";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** Start of the window of `sizeMs` that contains `at` (UTC aligned). */
export const windowStart = (at: Date, sizeMs: number): Date =>
	new Date(Math.floor(at.getTime() / sizeMs) * sizeMs);

/** Count stored in a window (0 when it has none). */
async function readWindowCount(key: string, window: Date): Promise<number> {
	const doc = await GameRateWindowModel.findOne({ key, window })
		.select("count")
		.lean();
	return doc?.count ?? 0;
}

/** Counts of several keys in one window, as this transaction sees them (0 when missing). */
export async function readWindowCounts(
	keys: readonly string[],
	window: Date,
	session: mongoose.ClientSession
): Promise<(key: string) => number> {
	const docs = await GameRateWindowModel.find(
		{ key: { $in: keys }, window },
		{ count: 1, key: 1 },
		{ session }
	).lean();
	const counts = new Map(docs.map((doc) => [doc.key, doc.count]));
	return (key) => counts.get(key) ?? 0;
}

interface WindowBump {
	/** Added to the count (default 1). */
	amount?: number;
	/**
	 * Keep the window at least `keepMs` past this time. A window of an event
	 * that happened hours ago would otherwise be born expired, and the TTL
	 * monitor could drop it in the middle of a flush.
	 */
	keepFrom?: Date;
	/**
	 * The window document expires this long after the window start, or after
	 * `keepFrom` when that is later (a window in the past, see `keepFrom`).
	 */
	keepMs: number;
	/** Count inside this transaction (left out of the options when absent). */
	session?: mongoose.ClientSession;
}

/** `$inc` a window's count (upserted) and return the new count. */
export async function bumpWindowCount(
	key: string,
	window: Date,
	{ amount = 1, keepFrom, keepMs, session }: WindowBump
): Promise<number> {
	const keepStart = Math.max(window.getTime(), keepFrom?.getTime() ?? 0);
	const doc = await GameRateWindowModel.findOneAndUpdate(
		{ key, window },
		{
			$inc: { count: amount },
			$setOnInsert: { expiresAt: new Date(keepStart + keepMs) },
		},
		{
			returnDocument: "after",
			...(session ? { session } : shortLivedWrite()),
			upsert: true,
		}
	).lean();
	return doc?.count ?? amount;
}

/** Per-minute counters (rate limits) are kept two hours. */
const MINUTE_WINDOW_KEEP_MS = 2 * HOUR_MS;

/** Count in the minute window of `at`. */
export const readMinuteCount = (key: string, at: Date): Promise<number> =>
	readWindowCount(key, windowStart(at, MINUTE_MS));

/** `$inc` the minute window of `at` and return the new count. */
export const bumpMinuteCount = (
	key: string,
	at: Date,
	options: Omit<WindowBump, "keepMs"> = {}
): Promise<number> =>
	bumpWindowCount(key, windowStart(at, MINUTE_MS), {
		...options,
		keepMs: MINUTE_WINDOW_KEEP_MS,
	});
