// Live hint feed: ONE MongoDB change stream per API process -> the hint hub
// (./hub.ts). It is the only publisher of hints. A change is reported when
// its transaction commits, whoever wrote it (this process, another API
// replica, the scheduler, a game server's event batch).
//
// The change stream keeps only the id fields the routes need of a changed
// document (`$project`), applies changes in small batches (one read per
// collection for the owners of updated rows, ./mapper.ts) and publishes each
// distinct hint of a batch once.
//
// The driver resumes short blips itself. After a real loss the feed is
// `down`, so open streams end and new ones are refused, so clients poll instead
// of trusting a stream that says nothing. It reopens with back-off from the
// last resume token; when that token cannot be used the hub publishes `reset`
// and every client refetches what it shows.
import { mongoose } from "@hype/db";
import { log } from "evlog";

import { jobStreamPipeline, routeAccepts } from "../../jobs/stream/watcher";
import type {
	ChangeEvent,
	ChangeStreamLike,
	WatchFn,
} from "../../lib/change-stream";
import { isHistoryLost, reopenDelayMs } from "../../lib/change-stream";
import { errorMessage } from "../../lib/errors";
import type { LiveFeedState } from "../../lib/health";
import type { LiveHub } from "./hub";
import type { LiveDoc, LiveLookup, LiveRoute } from "./mapper";
import { LiveDocResolver, notifyOf, specsOf } from "./mapper";

/** Changes collected for at most this long before they are applied. */
export const LIVE_FEED_BATCH_MS = 50;
/** Changes applied per batch. */
export const LIVE_FEED_BATCH_MAX = 500;
/**
 * More waiting changes than this are dropped and answered with one `reset`
 * (every client refetches), so a write storm cannot grow the buffer.
 */
export const LIVE_FEED_BUFFER_MAX = 5000;

export interface LiveFeedOptions {
	backoffInitialMs?: number;
	backoffMaxMs?: number;
	batchMs?: number;
	hub: LiveHub;
	/** Test seam: read id fields of documents (default: the collection). */
	lookup?: LiveLookup;
	/** Told on every state change (ending streams while the feed is down). */
	onState?: (state: LiveFeedState) => void;
	/** How long `ready` waits for the stream before it gives up waiting. */
	openTimeoutMs?: number;
	routes: readonly LiveRoute[];
	/** Test seam: open the change stream (default `db.watch`). */
	watch?: WatchFn;
}

export interface LiveFeed {
	close: () => Promise<void>;
	/** Resolves once the stream is open, was lost, or the open timed out. */
	ready: Promise<void>;
	/** Reopens after a loss (since the feed started). */
	restarts: () => number;
	/** Resolves once every received change is applied (tests). */
	settled: () => Promise<void>;
	state: () => LiveFeedState;
}

type RoutedChange = [LiveRoute, ChangeEvent];

/** Each change of a batch with every route that takes it, in commit order. */
function routedChanges(
	routes: readonly LiveRoute[],
	batch: readonly ChangeEvent[]
): RoutedChange[] {
	const pairs: RoutedChange[] = [];
	for (const change of batch) {
		for (const route of routes) {
			if (routeAccepts(route, change)) {
				pairs.push([route, change]);
			}
		}
	}
	return pairs;
}

/** Run the control routes (ending streams); one that throws stops no other. */
function runControls(pairs: readonly RoutedChange[]): void {
	for (const [route, change] of pairs) {
		try {
			route.control?.(change);
		} catch (error) {
			log.error({
				action: "live.feed.control_failed",
				error: errorMessage(error),
				route: route.name,
			});
		}
	}
}

const databaseLookup: LiveLookup = async (collection, ids, fields) => {
	const { db } = mongoose.connection;
	if (!db) {
		return [];
	}
	const projection = Object.fromEntries(fields.map((field) => [field, 1]));
	return (await db
		.collection(collection)
		// biome-ignore lint/suspicious/noExplicitAny: ids of any collection (ObjectId, string)
		.find({ _id: { $in: ids as any[] } }, { projection })
		.toArray()) as LiveDoc[];
};

/** The change stream pipeline: the routes' matches, then only what the feed reads. */
export function liveFeedPipeline(
	routes: readonly LiveRoute[],
	docFields: readonly string[]
): Record<string, unknown>[] {
	return [
		...jobStreamPipeline(routes),
		{
			$project: {
				_id: 1,
				documentKey: 1,
				ns: 1,
				operationType: 1,
				"updateDescription.removedFields": 1,
				"updateDescription.updatedFields": 1,
				...(docFields.length > 0
					? {
							fullDocument: Object.fromEntries(
								docFields.map((field) => [field, 1])
							),
						}
					: {}),
			},
		},
	];
}

export function startLiveFeed(options: LiveFeedOptions): LiveFeed {
	const { hub, routes } = options;
	const backoffInitial = options.backoffInitialMs ?? 1000;
	const backoffMax = options.backoffMaxMs ?? 30_000;
	const batchMs = options.batchMs ?? LIVE_FEED_BATCH_MS;
	const resolver = new LiveDocResolver(
		routes,
		options.lookup ?? databaseLookup
	);
	const pipeline = liveFeedPipeline(routes, resolver.allFields());
	const watch =
		options.watch ??
		((stages, opts) => {
			const { db } = mongoose.connection;
			if (!db) {
				throw new Error("no database connection");
			}
			return db.watch(stages, opts) as unknown as ChangeStreamLike;
		});

	let state: LiveFeedState = "starting";
	let stream: ChangeStreamLike | null = null;
	let attempts = 0;
	let restarts = 0;
	/** Where the next stream continues; null means "from now" (then `reset`). */
	let resumeToken: unknown = null;
	/** The next stream to open must tell clients to refetch. */
	let gap = false;
	let reopenTimer: ReturnType<typeof setTimeout> | null = null;
	let batchTimer: ReturnType<typeof setTimeout> | null = null;
	const buffer: ChangeEvent[] = [];
	let work: Promise<void> = Promise.resolve();
	let markReady: () => void = () => undefined;
	const ready = new Promise<void>((resolve) => {
		markReady = resolve;
	});

	const setState = (next: LiveFeedState) => {
		if (state === next || state === "stopped") {
			return;
		}
		state = next;
		try {
			options.onState?.(next);
		} catch {
			// the listener's own problem
		}
	};

	const apply = async (batch: ChangeEvent[]) => {
		const pairs = routedChanges(routes, batch);
		runControls(pairs);
		const docs = await resolver.resolve(batch);
		const published = new Set<string>();
		for (const [route, change] of pairs) {
			notifyOf(route, change, docs);
			for (const spec of specsOf(route, change, docs)) {
				const key = JSON.stringify(spec);
				if (!published.has(key)) {
					published.add(key);
					hub.hint(spec);
				}
			}
		}
	};

	const drain = async () => {
		while (buffer.length > 0) {
			const batch = buffer.splice(0, LIVE_FEED_BATCH_MAX);
			try {
				// biome-ignore lint/performance/noAwaitInLoops: batches apply in commit order
				await apply(batch);
			} catch (error) {
				// Hints of this batch are lost: say so instead of staying silent.
				log.error({
					action: "live.feed.batch_failed",
					error: errorMessage(error),
				});
				hub.reset();
			}
		}
	};

	const scheduleDrain = () => {
		if (batchTimer) {
			return;
		}
		batchTimer = setTimeout(() => {
			batchTimer = null;
			work = work.then(drain);
		}, batchMs);
		batchTimer.unref?.();
	};

	const onChange = (change: ChangeEvent) => {
		resumeToken = change._id ?? resumeToken;
		if (buffer.length >= LIVE_FEED_BUFFER_MAX) {
			buffer.length = 0;
			hub.reset();
			log.warn({ action: "live.feed.overflow" });
			return;
		}
		buffer.push(change);
		scheduleDrain();
	};

	function lost(which: ChangeStreamLike | null, error: unknown) {
		if (state === "stopped" || reopenTimer || (which && which !== stream)) {
			return;
		}
		stream = null;
		which?.close().catch(() => undefined);
		if (isHistoryLost(error)) {
			resumeToken = null;
		}
		if (resumeToken === null) {
			gap = true;
		}
		log.warn({
			action: "live.feed.lost",
			error: error ? errorMessage(error) : undefined,
		});
		setState("down");
		markReady();
		const delay = reopenDelayMs(attempts, backoffInitial, backoffMax);
		attempts += 1;
		reopenTimer = setTimeout(() => {
			reopenTimer = null;
			restarts += 1;
			open();
		}, delay);
		reopenTimer.unref?.();
	}

	function open(): void {
		if (state === "stopped") {
			return;
		}
		let opened: ChangeStreamLike;
		try {
			opened = watch(pipeline, resumeToken ? { resumeAfter: resumeToken } : {});
		} catch (error) {
			lost(null, error);
			return;
		}
		stream = opened;
		let established = false;
		const establish = () => {
			if (established || opened !== stream) {
				return;
			}
			established = true;
			attempts = 0;
			if (gap) {
				// Changes since the loss were not replayed.
				gap = false;
				hub.reset();
			}
			setState("live");
			markReady();
		};
		// The first resume token arrives with the server's answer to the
		// stream's aggregate; a change proves the stream is open too.
		opened.on("resumeTokenChanged", (token: unknown) => {
			if (opened === stream) {
				resumeToken = token ?? resumeToken;
				establish();
			}
		});
		opened.on("change", (change: ChangeEvent) => {
			if (opened === stream) {
				establish();
				onChange(change);
			}
		});
		opened.on("error", (error: unknown) => lost(opened, error));
		opened.on("close", () => lost(opened, null));
	}

	open();
	const openTimer = setTimeout(markReady, options.openTimeoutMs ?? 3000);
	openTimer.unref?.();
	ready.then(() => clearTimeout(openTimer)).catch(() => undefined);

	return {
		close: async () => {
			setState("stopped");
			clearTimeout(openTimer);
			if (reopenTimer) {
				clearTimeout(reopenTimer);
				reopenTimer = null;
			}
			if (batchTimer) {
				clearTimeout(batchTimer);
				batchTimer = null;
			}
			buffer.length = 0;
			const current = stream;
			stream = null;
			markReady();
			await current?.close().catch(() => undefined);
			await work.catch(() => undefined);
		},
		ready,
		restarts: () => restarts,
		settled: async () => {
			let seen: Promise<void> | null = null;
			while (seen !== work || batchTimer) {
				seen = work;
				if (batchTimer) {
					// biome-ignore lint/performance/noAwaitInLoops: wait for the batch window
					await new Promise((resolve) => setTimeout(resolve, batchMs));
				}
				await work;
			}
		},
		state: () => state,
	};
}
