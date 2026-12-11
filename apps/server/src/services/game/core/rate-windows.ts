// Fixed-window counters in `GameRateWindow` (`key` + window start): the
// per-server event meter, the per-event rate limits and the per-day casino
// caps all count here. A window document expires on its own (TTL). The time
// units below size the windows and the game API's other row lifetimes.
import type { mongoose } from "@hype/db";
import { GameRateWindowModel } from "@hype/db";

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

interface WindowBump {
	/** Added to the count (default 1). */
	amount?: number;
	/** The window document expires this long after the window start. */
	keepMs: number;
	/** Count inside this transaction (left out of the options when absent). */
	session?: mongoose.ClientSession;
}

/** `$inc` a window's count (upserted) and return the new count. */
export async function bumpWindowCount(
	key: string,
	window: Date,
	{ amount = 1, keepMs, session }: WindowBump
): Promise<number> {
	const doc = await GameRateWindowModel.findOneAndUpdate(
		{ key, window },
		{
			$inc: { count: amount },
			$setOnInsert: { expiresAt: new Date(window.getTime() + keepMs) },
		},
		{ returnDocument: "after", ...(session ? { session } : {}), upsert: true }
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
