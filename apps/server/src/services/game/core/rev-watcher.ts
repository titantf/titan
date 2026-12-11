// The change-stream rev watcher (ARCHITECTURE.md §7.2): website writes (bans,
// purchases, Titan+ …) bump the affected players' section revs so plugins
// refetch within ~1 s. This module owns the stream's lifecycle (open, resume,
// reopen with backoff, history-lost recovery, health); batching lives in
// ./rev-batcher.ts, the change to bump mapping in ./rev-changes.ts.
import { mongoose } from "@hype/db";
import type { ChangeStreamLike, WatchFn } from "../../../lib/change-stream";
import { isHistoryLost, reopenDelayMs } from "../../../lib/change-stream";
import { logGameError } from "./log";
import { createRevBatcher } from "./rev-batcher";
import type { ChangeEvent } from "./rev-changes";
import {
	beforeImageCollections,
	GAME_EVENTS_COLLECTION,
	watchedCollections,
} from "./rev-changes";
import { dropResumeToken, readRevCursor } from "./rev-cursor";
import { catchUpSince, enableBeforeImages } from "./rev-recovery";

export interface RevWatcherLag {
	/** How long the oldest unapplied change has been waiting (ms; 0 when caught up). */
	lagMs: number;
	/** Rev of the newest applied change. */
	lastRev: string | null;
	/** Changes received but not applied yet. */
	pending: number;
	/** Times the change stream was reopened after failing. */
	restarts: number;
}

export interface RevWatcher {
	close: () => Promise<void>;
	/** Backlog and staleness of the watcher (`/healthz`). */
	lag: () => RevWatcherLag;
	/**
	 * Resolves once the current change stream is established on the server
	 * (its first resume token or change): writes from then on are seen.
	 * Tests wait on it instead of sleeping.
	 */
	ready: () => Promise<void>;
	/** `unavailable` while the change stream is down (errored or closed, reopening with backoff) or after close() (`/healthz`). */
	state: () => "running" | "unavailable";
}

interface RevWatcherOptions {
	/** First reopen delay after the stream failed (doubles per attempt). */
	backoffInitialMs?: number;
	/** Upper bound of the reopen delay. */
	backoffMaxMs?: number;
	/** Test seam: open the change stream (default `db.watch`). */
	watch?: WatchFn;
}

// Shared change-stream type (lib/change-stream.ts), re-exported for the rev tests.
export type { ChangeStreamLike } from "../../../lib/change-stream";

/**
 * The change-stream filter: inserts, updates and replaces of the watched
 * collections, deletes of the `beforeImage` ones, and the last write of an
 * event transaction (what it announced).
 */
function changeStreamPipeline(collections: string[]) {
	return [
		{
			$match: {
				$or: [
					{
						"ns.coll": { $in: collections },
						operationType: { $in: ["insert", "update", "replace"] },
					},
					{
						"ns.coll": { $in: beforeImageCollections() },
						operationType: "delete",
					},
					// The last write of an event transaction (what it announced).
					{
						$or: [
							{
								"updateDescription.updatedFields.touched": {
									$exists: true,
								},
							},
							{
								"updateDescription.updatedFields.hotSections": {
									$exists: true,
								},
							},
						],
						"ns.coll": GAME_EVENTS_COLLECTION,
						operationType: "update",
					},
				],
			},
		},
	];
}

/**
 * Watch the registered collections and bump revs with each change's cluster
 * time (website purchase, equip, ban, Plus → game within ~1 s). Changes are
 * applied in batches (./rev-batcher.ts) and the resume token is saved once
 * per batch. Resumes from `GameRevCursor`.
 *
 * The driver resumes by itself after resumable errors (short blips). After a
 * non-resumable error or an unexpected close (e.g. a partition long enough to
 * clear the pool) the watcher reopens the stream with exponential backoff
 * (1 s → 60 s) from the saved token; when that token is no longer in the
 * oplog (history lost) it drops it, bumps everything changed since the last
 * checkpoint (`catchUpSince`) and starts from now. Without the watcher only
 * game events and the plugin's 10 min revalidation move revs (`players:revs`
 * reads GamePlayerRev, which nothing else bumps), so it must not stay down.
 */
export async function startRevWatcher(
	log: (msg: string, err?: unknown) => void = logGameError,
	options: RevWatcherOptions = {}
): Promise<RevWatcher | null> {
	const collections = watchedCollections();
	if (collections.length === 0) {
		return null;
	}
	const { db } = mongoose.connection;
	if (!db) {
		log("[game-revs] no database connection");
		return null;
	}
	await enableBeforeImages(log);
	const backoffInitial = options.backoffInitialMs ?? 1000;
	const backoffMax = options.backoffMaxMs ?? 60_000;
	const watch =
		options.watch ??
		((stages, opts) => db.watch(stages, opts) as unknown as ChangeStreamLike);
	const pipeline = changeStreamPipeline(collections);

	const batcher = createRevBatcher(log);
	let stream: ChangeStreamLike | null = null;
	let stopped = false;
	let reopenTimer: ReturnType<typeof setTimeout> | null = null;
	let attempts = 0;
	let restarts = 0;
	let historyLost = false;
	let catchUpFrom: Date | null = null;
	let established: Promise<void> = Promise.resolve();

	const open = async () => {
		const cursor = await readRevCursor();
		const opened = watch(pipeline, {
			// Pre-images exist only where enableBeforeImages turned them on.
			fullDocumentBeforeChange: "whenAvailable",
			...(cursor?.resumeToken ? { resumeAfter: cursor.resumeToken } : {}),
		});
		stream = opened;
		established = new Promise<void>((resolve) => {
			// The first resume token arrives with the server's answer to the
			// change stream's aggregate (its postBatchResumeToken); a change
			// proves the stream is open too.
			opened.on("resumeTokenChanged", () => resolve());
			opened.on("change", () => resolve());
		});
		opened.on("change", (change: ChangeEvent) => {
			attempts = 0;
			batcher.push(change);
		});
		opened.on("resumeTokenChanged", () => {
			attempts = 0;
		});
		opened.on("error", (err: unknown) => {
			if (opened === stream) {
				log("[game-revs] change stream failed; reopening", err);
				lost(opened, err);
			}
		});
		opened.on("close", () => {
			if (opened === stream && !stopped) {
				log("[game-revs] change stream closed; reopening");
				lost(opened, null);
			}
		});
	};

	const reopen = async () => {
		reopenTimer = null;
		if (stopped) {
			return;
		}
		try {
			if (historyLost) {
				// Drop the unusable token once (the stream then starts from
				// now) and remember where the checkpoint was.
				const cursor = await readRevCursor();
				catchUpFrom =
					(cursor?.updatedAt as Date | undefined) ??
					new Date(Date.now() - 10 * 60_000);
				await dropResumeToken();
				historyLost = false;
			}
			await open();
			if (catchUpFrom) {
				// After open(): changes from here on arrive on the stream; the
				// overlap with the catch-up is harmless ($max).
				const since = catchUpFrom;
				const bumped = await catchUpSince(since);
				catchUpFrom = null;
				log(
					`[game-revs] resume token lost: bumped ${bumped} player(s) changed since ${since.toISOString()}`
				);
			}
			restarts += 1;
		} catch (err) {
			log("[game-revs] change stream reopen failed", err);
			lost(stream, err);
		}
	};

	const lost = (failed: ChangeStreamLike | null, err: unknown) => {
		if (stopped || reopenTimer) {
			return;
		}
		if (isHistoryLost(err)) {
			historyLost = true;
		}
		if (failed === stream) {
			stream = null;
		}
		failed?.close().catch(() => undefined);
		const delay = reopenDelayMs(attempts, backoffInitial, backoffMax);
		attempts += 1;
		reopenTimer = setTimeout(() => {
			reopen().catch(() => undefined);
		}, delay);
		reopenTimer.unref?.();
	};

	try {
		await open();
	} catch (err) {
		log("[game-revs] change stream unavailable", err);
		return null;
	}
	return {
		close: async () => {
			stopped = true;
			if (reopenTimer) {
				clearTimeout(reopenTimer);
				reopenTimer = null;
			}
			const current = stream;
			stream = null;
			await current?.close();
			await batcher.flush();
		},
		lag: () => ({ ...batcher.lag(), restarts }),
		ready: () => established,
		state: () =>
			stream && !stream.closed && !stopped ? "running" : "unavailable",
	};
}
