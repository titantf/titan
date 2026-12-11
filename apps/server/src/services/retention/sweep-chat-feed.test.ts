// The sweep's chat deletes and the live chat feed, against the local replica
// set with a real change stream: a sweep publishes nothing to viewers; a
// moderator's delete, and any delete outside the sweep's transactions, still
// does. A feed that starts after a sweep, or a stream resumed after its marker,
// publishes none of its deletes either; the markers expire by TTL.
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	expect,
	test,
} from "bun:test";
import {
	CHAT_SIGNAL_TTL_SECONDS,
	ChatMessageModel,
	ChatSignalModel,
	mongoose,
	QUIET_DELETES_SIGNAL,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import type { ChatFeed } from "../chat/live/feed";
import { startChatFeed } from "../chat/live/feed";
import type { ChatLiveEvent } from "../chat/live/hub";
import { ChatHub } from "../chat/live/hub";
import type { TransactionFields } from "../chat/live/quiet-delete";
import { quietDeleteTracker, transactionKey } from "../chat/live/quiet-delete";
import { deleteMessage } from "../chat/messages";
import { chatMessageRule } from "./rules";
import { runRetention } from "./sweep";
import {
	closeRetentionDb,
	daysAgo,
	emptyCollections,
	insertChat,
	insertUser,
	openRetentionDb,
	remaining,
	SETUP_TIMEOUT_MS,
} from "./test-helpers";

const WAIT_MS = 15_000;

let feed: ChatFeed | null = null;

beforeAll(() => openRetentionDb(SERVER_TEST_DB_URL), SETUP_TIMEOUT_MS);
afterAll(closeRetentionDb);
beforeEach(emptyCollections);
afterEach(async () => {
	await feed?.close();
	feed = null;
});

/** Start a feed on the real change stream; every event it publishes is kept. */
async function watchFeed(): Promise<ChatLiveEvent[]> {
	const hub = new ChatHub();
	const events: ChatLiveEvent[] = [];
	hub.subscribe((entry) => events.push(entry.event));
	feed = startChatFeed({ hub, openTimeoutMs: WAIT_MS });
	await feed.ready;
	expect(feed.state()).toBe("live");
	return events;
}

/** The ids of the delete events published so far. */
const deletes = (events: ChatLiveEvent[]) =>
	events.flatMap((e) => (e.kind === "delete" ? [e.id] : []));

/** Run only the chat rule, deleting. */
const sweepChat = (batchSize?: number) =>
	runRetention({
		limits: { batchSize, pauseMs: 0 },
		mode: "delete",
		rules: [chatMessageRule],
	});

interface RawChange extends TransactionFields {
	_id: unknown;
	clusterTime?: unknown;
	fullDocument?: { kind?: string };
	ns: { coll?: string };
	operationType: string;
}

/** A plain change stream on chat lines and signals; every change is kept. */
async function rawStream(options: Record<string, unknown> = {}) {
	const { db } = mongoose.connection;
	if (!db) {
		throw new Error("not connected");
	}
	const names = [ChatMessageModel, ChatSignalModel].map(
		(model) => model.collection.collectionName
	);
	const stream = db.watch([{ $match: { "ns.coll": { $in: names } } }], options);
	const seen: RawChange[] = [];
	stream.on("change", (change) => seen.push(change as unknown as RawChange));
	await new Promise((resolve) => stream.once("resumeTokenChanged", resolve));
	return { seen, stream };
}

async function until(done: () => boolean): Promise<void> {
	const end = Date.now() + WAIT_MS;
	while (!done()) {
		if (Date.now() > end) {
			throw new Error("timed out waiting for the feed");
		}
		// biome-ignore lint/performance/noAwaitInLoops: polling for a condition
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
}

test(
	"a sweep of old lines publishes nothing; a moderator's delete of a fresh line still publishes",
	async () => {
		const player = await insertUser();
		const old = await Promise.all(
			[400, 401, 402, 403, 404].map((days) => insertChat(player, daysAgo(days)))
		);
		const events = await watchFeed();

		// Batches of two: three transactions, each with its own quiet marker.
		const report = await runRetention({
			limits: { batchSize: 2, pauseMs: 0 },
			mode: "delete",
			rules: [chatMessageRule],
		});
		expect("collections" in report && report.collections[0]?.deleted).toBe(5);
		expect(await remaining(ChatMessageModel, old)).toEqual(
			old.map(() => false)
		);

		const fresh = await insertChat(player, new Date());
		await deleteMessage(String(fresh));
		// The stream reports commits in order: once the moderator's delete is
		// here, every event of the sweep before it has been handled too.
		await until(() => deletes(events).includes(String(fresh)));
		expect(deletes(events)).toEqual([String(fresh)]);
		expect(events.map((e) => e.kind)).toEqual(["message", "delete"]);
	},
	WAIT_MS * 3
);

test(
	"a moderator's delete publishes on a feed that has seen no sweep",
	async () => {
		const player = await insertUser();
		const line = await insertChat(player, new Date());
		const events = await watchFeed();
		await deleteMessage(String(line));
		await until(() => deletes(events).length > 0);
		expect(deletes(events)).toEqual([String(line)]);
	},
	WAIT_MS * 2
);

test(
	"a feed opened after a sweep committed publishes none of its deletes",
	async () => {
		const player = await insertUser();
		await insertChat(player, daysAgo(400));
		await sweepChat();
		const line = await insertChat(player, new Date());
		const events = await watchFeed();
		await deleteMessage(String(line));
		await until(() => deletes(events).length > 0);
		expect(deletes(events)).toEqual([String(line)]);
	},
	WAIT_MS * 2
);

test(
	"a sweep batch is one commit: the marker comes first, every delete shares its transaction and time, and a stream resumed after the marker keeps that transaction",
	async () => {
		const player = await insertUser();
		const old = await Promise.all(
			[400, 401, 402].map((days) => insertChat(player, daysAgo(days)))
		);
		const first = await rawStream();
		await sweepChat();
		await until(() => first.seen.length === old.length + 1);
		await first.stream.close();

		const [marker, ...lines] = first.seen;
		expect(marker?.ns.coll).toBe(ChatSignalModel.collection.collectionName);
		expect(marker?.fullDocument?.kind).toBe(QUIET_DELETES_SIGNAL);
		const key = transactionKey(marker ?? {});
		expect(key).not.toBeNull();
		for (const change of lines) {
			expect(change.operationType).toBe("delete");
			expect(transactionKey(change)).toBe(key);
			expect(String(change.clusterTime)).toBe(String(marker?.clusterTime));
		}

		// The driver resumes a broken stream from the last token it handed out;
		// after the marker, what follows is the rest of that same transaction.
		const resumed = await rawStream({ resumeAfter: marker?._id });
		await until(() => resumed.seen.length === old.length);
		await resumed.stream.close();
		const tracker = quietDeleteTracker();
		tracker.marked(marker ?? {});
		expect(resumed.seen.map((change) => tracker.publishes(change))).toEqual(
			old.map(() => false)
		);
	},
	WAIT_MS * 3
);

test(
	"the sweep's markers carry only a kind and a time, and expire with the chat signal TTL",
	async () => {
		const player = await insertUser();
		await Promise.all(
			[400, 401, 402].map((days) => insertChat(player, daysAgo(days)))
		);
		const before = Date.now();
		await sweepChat(2);
		const markers = await ChatSignalModel.collection
			.find({ kind: QUIET_DELETES_SIGNAL })
			.toArray();
		expect(markers).toHaveLength(2);
		for (const row of markers) {
			expect(Object.keys(row).sort()).toEqual(["_id", "createdAt", "kind"]);
			expect(row.createdAt).toBeInstanceOf(Date);
			expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
		}
		const ttl = (await ChatSignalModel.collection.indexes()).find(
			(index) => index.expireAfterSeconds !== undefined
		);
		expect(ttl?.key).toEqual({ createdAt: 1 });
		expect(ttl?.expireAfterSeconds).toBe(CHAT_SIGNAL_TTL_SECONDS);
	},
	WAIT_MS
);

test(
	"after a sweep, a delete in another transaction still publishes",
	async () => {
		const player = await insertUser();
		await insertChat(player, daysAgo(400));
		const line = await insertChat(player, new Date());
		const events = await watchFeed();
		await runRetention({
			limits: { pauseMs: 0 },
			mode: "delete",
			rules: [chatMessageRule],
		});
		await withTransaction((session) =>
			ChatMessageModel.collection.deleteOne({ _id: line }, { session })
		);
		await until(() => deletes(events).length > 0);
		expect(deletes(events)).toEqual([String(line)]);
	},
	WAIT_MS * 2
);
