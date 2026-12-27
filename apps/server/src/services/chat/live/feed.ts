// Live chat feed: MongoDB change stream -> hub (live/hub.ts).
//
// The change stream is the only writer of the hub. It reports every chat
// line when its transaction COMMITS, whoever wrote it (the website, a game
// server's event batch, another API replica), and in commit order. The old
// design asked "any id greater than the last one I saw?" every second; an
// in-game line gets its id when its batch transaction starts, so a website
// line posted before that transaction committed moved every cursor past it
// and the in-game line was never delivered.
//
// The driver resumes the stream by itself after short blips. After a real
// loss (error, close, dropped database) the feed keeps chat moving with a
// 1 s database poll, reopens the stream with backoff (1 s to 30 s) and then
// publishes `reset`, so consumers reload what they may have missed (removed
// messages, typing and join/leave lines are not polled).
//
// Chat deletes made inside a quiet-delete transaction (the retention sweep,
// ./quiet-delete.ts) are not published; every other delete is.
import {
	BLOCKS_SIGNAL,
	ChatMapChangeModel,
	ChatMapLineModel,
	ChatMessageModel,
	ChatPlayerLineModel,
	ChatSignalModel,
	mongoose,
	QUIET_DELETES_SIGNAL,
} from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";
import { log } from "evlog";

import type { MapChangeRow } from "../map-changes";
import type { MapLineRow } from "../map-lines";
import type { PlayerLineRow } from "../player-line-reads";
import { type ChatHub, type ChatLiveRow, chatHub } from "./hub";
import { quietDeleteTracker, type TransactionFields } from "./quiet-delete";

export type ChatFeedState = "live" | "polling" | "starting" | "stopped";

/** The part of the driver's ChangeStream the feed uses. */
export interface ChatChangeStream {
	close: () => Promise<void>;
	on: (
		event: "change" | "close" | "error" | "resumeTokenChanged",
		// biome-ignore lint/suspicious/noExplicitAny: event-specific listener arguments
		listener: (...args: any[]) => void
	) => unknown;
}

interface Change extends TransactionFields {
	documentKey?: { _id?: unknown };
	fullDocument?: Record<string, unknown>;
	ns?: { coll?: string };
	operationType?: string;
}

export interface ChatFeedOptions {
	backoffInitialMs?: number;
	backoffMaxMs?: number;
	hub?: ChatHub;
	/** How long `ready` waits for the stream before chat starts on the poll. */
	openTimeoutMs?: number;
	pollMs?: number;
	/** Test seam: open the change stream (default `db.watch`). */
	watch?: (pipeline: Record<string, unknown>[]) => ChatChangeStream;
}

export interface ChatFeed {
	close: () => Promise<void>;
	/** Resolves once the stream is open (or the poll took over). */
	ready: Promise<void>;
	state: () => ChatFeedState;
}

const POLL_BATCH = 200;

export function startChatFeed(options: ChatFeedOptions = {}): ChatFeed {
	const hub = options.hub ?? chatHub();
	const backoffInitial = options.backoffInitialMs ?? 1000;
	const backoffMax = options.backoffMaxMs ?? 30_000;
	const pollMs = options.pollMs ?? 1000;
	const messages = ChatMessageModel.collection.collectionName;
	const signals = ChatSignalModel.collection.collectionName;
	const maps = ChatMapChangeModel.collection.collectionName;
	const mapLines = ChatMapLineModel.collection.collectionName;
	const playerLines = ChatPlayerLineModel.collection.collectionName;
	const pipeline = [
		{
			$match: {
				$or: [
					{
						"ns.coll": messages,
						operationType: { $in: ["insert", "delete"] },
					},
					{
						"ns.coll": { $in: [signals, maps, mapLines, playerLines] },
						operationType: "insert",
					},
				],
			},
		},
	];
	const watch =
		options.watch ??
		((stages) => {
			const { db } = mongoose.connection;
			if (!db) {
				throw new Error("no database connection");
			}
			return db.watch(stages) as unknown as ChatChangeStream;
		});

	let markReady: () => void = () => undefined;
	const ready = new Promise<void>((resolve) => {
		markReady = resolve;
	});

	let state: ChatFeedState = "starting";
	let stream: ChatChangeStream | null = null;
	let attempts = 0;
	let lostOnce = false;
	let reopenTimer: ReturnType<typeof setTimeout> | null = null;
	let pollTimer: ReturnType<typeof setInterval> | null = null;
	let polling = false;
	/** Newest message id seen, as hex (where the fallback poll continues). */
	let lastId = String(
		mongoose.Types.ObjectId.createFromTime(Math.floor(Date.now() / 1000))
	);
	const quiet = quietDeleteTracker();
	const publishDelete = (change: Change) => {
		if (quiet.publishes(change)) {
			hub.publish({ id: String(change.documentKey?._id), kind: "delete" });
		}
	};

	// Ids are fixed-width hex, so string order is id order.
	const sawId = (id: unknown) => {
		const hex = String(id);
		if (isObjectIdString(hex) && hex > lastId) {
			lastId = hex;
		}
	};

	/**
	 * A chat line. A chat bubble's phrase (titantf/titan#1776) and team chat
	 * (titantf/titan#2805) are in no public chat.
	 */
	const publishMessage = (
		row: ChatLiveRow & { bubble?: boolean | null; teamOnly?: boolean | null }
	) => {
		sawId(row._id);
		if (!(row.bubble || row.teamOnly)) {
			hub.publish({ kind: "message", row });
		}
	};

	/** A system line: a map start, a map line, or players who came or went. */
	const publishServerRow = (coll: string, doc: Record<string, unknown>) => {
		if (coll === maps) {
			hub.publish({ kind: "map", row: doc as unknown as MapChangeRow });
			return;
		}
		if (coll === mapLines) {
			if (doc.shown === true) {
				hub.publish({ kind: "mapLine", row: doc as unknown as MapLineRow });
			}
			return;
		}
		if (coll === playerLines) {
			hub.publish({ kind: "presence", row: doc as unknown as PlayerLineRow });
		}
	};

	/** A signal row: someone is typing, or changed who they block. */
	const publishSignal = (doc: Record<string, unknown>) => {
		if (doc.kind === "typing") {
			hub.publish({
				channel: String(doc.channel),
				kind: "typing",
				steamId: String(doc.steamId),
			});
		} else if (doc.kind === BLOCKS_SIGNAL) {
			hub.publish({ kind: "blocks", userId: String(doc.userId) });
		}
	};

	const handle = (change: Change) => {
		const coll = change.ns?.coll ?? "";
		const doc = change.fullDocument;
		if (coll === signals && doc?.kind === QUIET_DELETES_SIGNAL) {
			quiet.marked(change);
		} else if (coll === messages && change.operationType === "delete") {
			publishDelete(change);
		} else if (coll === messages && doc) {
			publishMessage(doc as unknown as ChatLiveRow);
		} else if (coll === signals && doc) {
			publishSignal(doc);
		} else if (doc) {
			publishServerRow(coll, doc);
		}
	};

	const poll = async () => {
		if (polling) {
			return;
		}
		polling = true;
		try {
			const rows = await ChatMessageModel.find({
				_id: { $gt: new mongoose.Types.ObjectId(lastId) },
			})
				.sort({ _id: 1 })
				.limit(POLL_BATCH)
				.lean<ChatLiveRow[]>();
			for (const row of rows) {
				publishMessage(row);
			}
		} catch {
			// The database is away: the next tick tries again.
		} finally {
			polling = false;
		}
	};
	const startPoll = () => {
		if (!pollTimer && state !== "stopped") {
			state = "polling";
			pollTimer = setInterval(() => {
				poll().catch(() => undefined);
			}, pollMs);
			pollTimer.unref?.();
		}
	};
	const stopPoll = () => {
		if (pollTimer) {
			clearInterval(pollTimer);
			pollTimer = null;
		}
	};

	const lost = (which: ChatChangeStream, err?: unknown) => {
		if (which !== stream || state === "stopped") {
			return;
		}
		stream = null;
		lostOnce = true;
		which.close().catch(() => undefined);
		log.warn({
			action: "chat.feed",
			error: err instanceof Error ? err.message : undefined,
			phase: "lost",
		});
		startPoll();
		markReady();
		const delay = Math.min(backoffMax, backoffInitial * 2 ** attempts);
		attempts += 1;
		reopenTimer = setTimeout(open, delay);
		reopenTimer.unref?.();
	};

	function open(): void {
		reopenTimer = null;
		if (state === "stopped") {
			return;
		}
		let opened: ChatChangeStream;
		try {
			opened = watch(pipeline);
		} catch (err) {
			// No connection yet: behave like a lost stream.
			stream = { close: () => Promise.resolve(), on: () => undefined };
			lost(stream, err);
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
			stopPoll();
			state = "live";
			if (lostOnce) {
				// Catch what the gap hid (the poll does not see removals).
				poll()
					.catch(() => undefined)
					.finally(() => hub.publish({ kind: "reset" }));
				log.info({ action: "chat.feed", phase: "reopened" });
			}
			markReady();
		};
		// The first resume token arrives with the server's answer to the
		// stream's aggregate; a change proves the stream is open too.
		opened.on("resumeTokenChanged", establish);
		opened.on("change", (change: Change) => {
			establish();
			handle(change);
		});
		opened.on("error", (err: unknown) => lost(opened, err));
		opened.on("close", () => lost(opened));
	}

	open();
	const openTimer = setTimeout(() => {
		if (state === "starting") {
			startPoll();
		}
		markReady();
	}, options.openTimeoutMs ?? 3000);
	openTimer.unref?.();
	ready.then(() => clearTimeout(openTimer)).catch(() => undefined);

	return {
		close: async () => {
			state = "stopped";
			clearTimeout(openTimer);
			stopPoll();
			if (reopenTimer) {
				clearTimeout(reopenTimer);
			}
			const current = stream;
			stream = null;
			markReady();
			await current?.close().catch(() => undefined);
		},
		ready,
		state: () => state,
	};
}

// `bun --hot` re-evaluates modules: the feed is process-wide state.
const registry = globalThis as { __hypeChatFeed?: ChatFeed | null };

/**
 * Start the process-wide feed if it is not running and wait until it
 * delivers. Every consumer calls this first; index.ts calls it at boot so the
 * ring is warm before the first viewer arrives.
 */
export async function ensureChatFeed(): Promise<ChatFeed> {
	registry.__hypeChatFeed ??= startChatFeed();
	const feed = registry.__hypeChatFeed;
	await feed.ready;
	return feed;
}

/** State for `/healthz` and tests ("stopped" when never started). */
export const chatFeedState = (): ChatFeedState =>
	registry.__hypeChatFeed?.state() ?? "stopped";

/** Close the feed (shutdown, hot reload, tests). */
export async function stopChatFeed(): Promise<void> {
	const feed = registry.__hypeChatFeed;
	registry.__hypeChatFeed = null;
	await feed?.close();
}
