// The scheduler's job stream: ONE MongoDB change stream for every event the
// jobs react to (delayed job rows, records whose due time a queued job
// carries, inserts that trigger a job). Each consumer registers a route
// (collection, operations, the fields an update must touch); changes are
// applied in small batches and the resume token is saved after each batch,
// so a restart resumes where the last scheduler stopped and changes made in
// between are not lost. Without a usable token (first start, the routes
// changed, history lost) the routes' `onFreshStart` catch up instead.
// Same reopen strategy as the game rev watcher (services/game/core/revs.ts):
// the driver resumes short blips itself; after a non-resumable error or an
// unexpected close the stream reopens with exponential back-off.
import { createHash } from "node:crypto";
import { GameRevCursorModel, mongoose } from "@hype/db";
import { log } from "evlog";

import {
	type ChangeEvent,
	type ChangeStreamLike,
	isHistoryLost,
	reopenDelayMs,
	type WatchFn,
} from "../../lib/change-stream";
import { incCounter, setGauge } from "../../lib/metrics";

export type StreamOperation = "insert" | "update" | "replace" | "delete";

export interface StreamRoute {
	collection: string;
	/** Updates count only when one of these top-level fields was set or removed. */
	fields?: readonly string[];
	/** Extra `$match` conditions on the change event (e.g. on `fullDocument` of inserts). */
	match?: Record<string, unknown>;
	/** Unique; part of the resume cursor key (changing the routes starts fresh). */
	name: string;
	onChanges: (changes: ChangeEvent[]) => Promise<void>;
	/** The stream started without a usable resume token: catch up on what it may have missed. */
	onFreshStart?: () => Promise<void>;
	operations: readonly StreamOperation[];
}

/**
 * The part of a route that decides which changes it gets. The live hint feed
 * (services/live/feed.ts) builds its pipeline from the same shape.
 */
export type StreamRouteShape = Pick<
	StreamRoute,
	"collection" | "fields" | "match" | "operations"
>;

/** Changes per batch… */
export const JOB_STREAM_BATCH_MAX = 500;
/** …collected for at most this long after the first one arrives. */
export const JOB_STREAM_BATCH_WINDOW_MS = 100;
/** While no change arrives, the latest resume token is saved this often. */
export const JOB_STREAM_TOKEN_SAVE_MS = 60_000;

/** Cursor rows of the job stream in `game_rev_cursors` (one per route set). */
export const JOB_STREAM_CURSOR_PREFIX = "jobs-stream:";

/** Short hash of the routes: a new route set gets its own cursor. */
export function routeSignature(routes: readonly StreamRoute[]): string {
	const shape = routes
		.map((r) => ({
			c: r.collection,
			f: [...(r.fields ?? [])].sort(),
			m: r.match ?? null,
			n: r.name,
			o: [...r.operations].sort(),
		}))
		.sort((a, b) => a.n.localeCompare(b.n));
	return createHash("sha256")
		.update(JSON.stringify(shape))
		.digest("hex")
		.slice(0, 12);
}

/** Whether an update touched one of `fields` (set or removed). */
const touches = (change: ChangeEvent, fields: readonly string[]) => {
	const set = Object.keys(change.updateDescription?.updatedFields ?? {});
	const removed = change.updateDescription?.removedFields ?? [];
	return [...set, ...removed].some((path) =>
		fields.some((f) => path === f || path.startsWith(`${f}.`))
	);
};

/** In-process twin of the route's `$match` (several routes share a collection). */
export function routeAccepts(
	route: StreamRouteShape,
	change: ChangeEvent
): boolean {
	const op = change.operationType as StreamOperation | undefined;
	if (
		change.ns?.coll !== route.collection ||
		!op ||
		!route.operations.includes(op)
	) {
		return false;
	}
	return !(op === "update" && route.fields && !touches(change, route.fields));
}

/**
 * `touches` for the database. A write inside a field (`$set: { "flair.theme": … }`)
 * is reported under its whole path as one key, `"flair.theme"`, which a match
 * on `updatedFields.flair` does not find: compare the first part of each path.
 */
const touchesInside = (fields: readonly string[]) => ({
	$expr: {
		$anyElementTrue: [
			{
				$map: {
					as: "path",
					in: {
						$in: [
							{ $arrayElemAt: [{ $split: ["$$path", "."] }, 0] },
							{ $literal: [...fields] },
						],
					},
					input: {
						$concatArrays: [
							{
								$map: {
									as: "field",
									in: "$$field.k",
									input: {
										$objectToArray: {
											$ifNull: ["$updateDescription.updatedFields", {}],
										},
									},
								},
							},
							{ $ifNull: ["$updateDescription.removedFields", []] },
						],
					},
				},
			},
		],
	},
});

function routeMatch(route: StreamRouteShape): Record<string, unknown> {
	const others = route.operations.filter((op) => op !== "update");
	const clauses: Record<string, unknown>[] = [];
	if (others.length > 0) {
		clauses.push({ operationType: { $in: others } });
	}
	if (route.operations.includes("update")) {
		clauses.push({
			operationType: "update",
			...(route.fields
				? {
						$or: [
							...route.fields.map((f) => ({
								[`updateDescription.updatedFields.${f}`]: { $exists: true },
							})),
							{ "updateDescription.removedFields": { $in: [...route.fields] } },
							touchesInside(route.fields),
						],
					}
				: {}),
		});
	}
	return {
		$and: [
			{ "ns.coll": route.collection },
			...(route.match ? [route.match] : []),
			{ $or: clauses },
		],
	};
}

/** The change stream pipeline for a route set. */
export const jobStreamPipeline = (routes: readonly StreamRouteShape[]) => [
	{ $match: { $or: routes.map(routeMatch) } },
];

export interface JobStream {
	close: () => Promise<void>;
	/** Resolves once the stream is established (tests wait on it). */
	ready: () => Promise<void>;
	/** Resolves once no batch or catch-up is in flight (tests). */
	settled: () => Promise<void>;
	state: () => "running" | "unavailable";
}

export interface JobStreamOptions {
	backoffInitialMs?: number;
	backoffMaxMs?: number;
	/** Told when the stream goes up or down (the dispatcher's safety sleep). */
	onState?: (up: boolean) => void;
	/** Test seam: open the change stream (default `db.watch`). */
	watch?: WatchFn;
}

const errorMessage = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

/** Open the job stream; null when there is no database connection. */
export async function startJobStream(
	routes: readonly StreamRoute[],
	options: JobStreamOptions = {}
): Promise<JobStream | null> {
	const { db } = mongoose.connection;
	if (!db || routes.length === 0) {
		return null;
	}
	const key = `${JOB_STREAM_CURSOR_PREFIX}${routeSignature(routes)}`;
	const pipeline = jobStreamPipeline(routes);
	const backoffInitial = options.backoffInitialMs ?? 1000;
	const backoffMax = options.backoffMaxMs ?? 60_000;
	const watch =
		options.watch ??
		((stages, opts) => db.watch(stages, opts) as unknown as ChangeStreamLike);

	const buffer: ChangeEvent[] = [];
	let batchTimer: ReturnType<typeof setTimeout> | null = null;
	let work: Promise<void> = Promise.resolve();
	let draining = false;
	let stream: ChangeStreamLike | null = null;
	let stopped = false;
	let reopenTimer: ReturnType<typeof setTimeout> | null = null;
	let attempts = 0;
	let historyLost = false;
	let latestToken: unknown = null;
	let established: Promise<void> = Promise.resolve();

	const setUp = (up: boolean) => {
		setGauge("hype_job_stream_up", up ? 1 : 0);
		options.onState?.(up);
	};

	const saveToken = async (token: unknown) => {
		await GameRevCursorModel.updateOne(
			{ key },
			{ $set: { resumeToken: token, updatedAt: new Date() } },
			{ upsert: true }
		);
	};

	const deliver = async (batch: ChangeEvent[]) => {
		for (const route of routes) {
			const mine = batch.filter((change) => routeAccepts(route, change));
			if (mine.length === 0) {
				continue;
			}
			try {
				// biome-ignore lint/performance/noAwaitInLoops: routes apply in order
				await route.onChanges(mine);
			} catch (error) {
				// A lost wake-up only delays: the job's backstop schedule covers it.
				log.error({
					action: "job.stream.route_failed",
					error: errorMessage(error),
					route: route.name,
				});
			}
		}
	};

	const drain = async () => {
		draining = true;
		try {
			while (buffer.length > 0) {
				const batch = buffer.splice(0, JOB_STREAM_BATCH_MAX);
				// biome-ignore lint/performance/noAwaitInLoops: batches apply in order (resume token)
				await deliver(batch);
				await saveToken(batch.at(-1)?._id).catch((error: unknown) => {
					log.warn({
						action: "job.stream.checkpoint_failed",
						error: errorMessage(error),
					});
				});
			}
		} finally {
			draining = false;
		}
	};

	const scheduleDrain = (immediate: boolean) => {
		if (draining) {
			return; // the running drain picks the new changes up
		}
		if (batchTimer) {
			if (!immediate) {
				return;
			}
			clearTimeout(batchTimer);
		}
		const begin = () => {
			batchTimer = null;
			work = work.then(drain);
		};
		if (immediate) {
			begin();
		} else {
			batchTimer = setTimeout(begin, JOB_STREAM_BATCH_WINDOW_MS);
			batchTimer.unref?.();
		}
	};

	// Quiet periods: keep the saved token recent, so a restart resumes close
	// to now instead of replaying (or losing) a long stretch of the oplog.
	const tokenTimer = setInterval(() => {
		if (latestToken && buffer.length === 0 && !draining && !batchTimer) {
			const token = latestToken;
			latestToken = null;
			saveToken(token).catch(() => undefined);
		}
	}, JOB_STREAM_TOKEN_SAVE_MS);
	tokenTimer.unref?.();

	const catchUp = async () => {
		await GameRevCursorModel.deleteMany({
			key: { $ne: key, $regex: `^${JOB_STREAM_CURSOR_PREFIX}` },
		});
		for (const route of routes) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one catch-up at a time
				await route.onFreshStart?.();
			} catch (error) {
				log.error({
					action: "job.stream.catch_up_failed",
					error: errorMessage(error),
					route: route.name,
				});
			}
		}
	};

	const open = async () => {
		const cursor = await GameRevCursorModel.findOne({ key }).lean();
		const resumeToken = cursor?.resumeToken ?? null;
		const opened = watch(
			pipeline,
			resumeToken ? { resumeAfter: resumeToken } : {}
		);
		stream = opened;
		established = new Promise<void>((resolve) => {
			opened.on("resumeTokenChanged", () => resolve());
			opened.on("change", () => resolve());
		});
		established.then(() => {
			if (opened === stream) {
				setUp(true);
			}
		});
		opened.on("change", (change: ChangeEvent) => {
			attempts = 0;
			buffer.push(change);
			scheduleDrain(buffer.length >= JOB_STREAM_BATCH_MAX);
		});
		opened.on("resumeTokenChanged", (token: unknown) => {
			attempts = 0;
			latestToken = token;
		});
		opened.on("error", (error: unknown) => {
			if (opened === stream) {
				log.warn({
					action: "job.stream.failed",
					error: errorMessage(error),
				});
				lost(opened, error);
			}
		});
		opened.on("close", () => {
			if (opened === stream && !stopped) {
				log.warn({ action: "job.stream.closed" });
				lost(opened, null);
			}
		});
		if (!resumeToken) {
			// After the stream opened: from here on changes arrive on it, and
			// the catch-up covers everything before (overlaps are idempotent).
			work = work.then(catchUp);
		}
	};

	const reopen = async () => {
		reopenTimer = null;
		if (stopped) {
			return;
		}
		try {
			if (historyLost) {
				await GameRevCursorModel.updateOne(
					{ key },
					{ $unset: { resumeToken: 1 } }
				);
				historyLost = false;
			}
			await open();
			incCounter("hype_job_stream_restarts_total");
		} catch (error) {
			log.warn({
				action: "job.stream.reopen_failed",
				error: errorMessage(error),
			});
			lost(stream, error);
		}
	};

	function lost(failed: ChangeStreamLike | null, error: unknown) {
		if (stopped || reopenTimer) {
			return;
		}
		if (isHistoryLost(error)) {
			historyLost = true;
		}
		if (failed === stream) {
			stream = null;
		}
		setUp(false);
		failed?.close().catch(() => undefined);
		const delay = reopenDelayMs(attempts, backoffInitial, backoffMax);
		attempts += 1;
		reopenTimer = setTimeout(() => {
			reopen().catch(() => undefined);
		}, delay);
		reopenTimer.unref?.();
	}

	try {
		await open();
	} catch (error) {
		log.warn({ action: "job.stream.unavailable", error: errorMessage(error) });
		lost(null, error);
	}

	return {
		close: async () => {
			stopped = true;
			clearInterval(tokenTimer);
			if (reopenTimer) {
				clearTimeout(reopenTimer);
				reopenTimer = null;
			}
			const current = stream;
			stream = null;
			await current?.close().catch(() => undefined);
			if (batchTimer) {
				clearTimeout(batchTimer);
				batchTimer = null;
			}
			work = work.then(drain);
			await work;
		},
		ready: () => established,
		settled: async () => {
			let seen: Promise<void> | null = null;
			while (seen !== work || batchTimer || draining) {
				seen = work;
				if (batchTimer) {
					// biome-ignore lint/performance/noAwaitInLoops: wait for the batch window
					await new Promise((resolve) =>
						setTimeout(resolve, JOB_STREAM_BATCH_WINDOW_MS)
					);
				}
				await work;
			}
		},
		state: () =>
			stream && !stream.closed && !stopped ? "running" : "unavailable",
	};
}
