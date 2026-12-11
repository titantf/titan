// MongoDB change-stream types and helpers shared by the change-stream
// consumers: the game rev watcher (services/game/core/revs.ts) and the job
// stream of the scheduler (jobs/stream/watcher.ts).

export interface ChangeEvent {
	_id: unknown;
	clusterTime?: unknown;
	documentKey?: { _id?: unknown };
	fullDocument?: Record<string, unknown> | null;
	/** Pre-image (only on collections with `beforeImage` watches). */
	fullDocumentBeforeChange?: Record<string, unknown> | null;
	/** Session of a transactional write (with `txnNumber`: one transaction). */
	lsid?: { id?: unknown };
	ns?: { coll?: string };
	operationType?: string;
	txnNumber?: unknown;
	updateDescription?: {
		removedFields?: string[];
		updatedFields?: Record<string, unknown>;
	};
}

/** The part of the driver's ChangeStream the consumers use. */
export interface ChangeStreamLike {
	close: () => Promise<void>;
	readonly closed: boolean;
	on: (
		event: "change" | "error" | "close" | "resumeTokenChanged",
		// biome-ignore lint/suspicious/noExplicitAny: event-specific listener arguments
		listener: (...args: any[]) => void
	) => unknown;
}

/** Open a change stream (default `db.watch`; tests inject failing streams). */
export type WatchFn = (
	pipeline: Record<string, unknown>[],
	options: Record<string, unknown>
) => ChangeStreamLike;

const RESUME_LOST_MESSAGE = /resume (?:point|token).*(?:no longer|not found)/iu;

/** Error codes after which the saved resume token can never be used again. */
const HISTORY_LOST_CODES = new Set([
	280, // ChangeStreamFatalError ("resume token was not found")
	286, // ChangeStreamHistoryLost (resume point fell off the oplog)
]);

export function isHistoryLost(err: unknown): boolean {
	if (typeof err !== "object" || err === null) {
		return false;
	}
	const { code, message } = err as { code?: number; message?: string };
	return (
		(typeof code === "number" && HISTORY_LOST_CODES.has(code)) ||
		RESUME_LOST_MESSAGE.test(message ?? "")
	);
}

/** Reopen delay after the `attempt`-th consecutive failure (exponential, capped). */
export const reopenDelayMs = (
	attempt: number,
	initialMs: number,
	maxMs: number
) => Math.min(maxMs, initialMs * 2 ** attempt);
