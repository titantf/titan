// The hint feed with a fake change stream: what it asks MongoDB for, how
// changes become hints, and what happens when the stream is lost.
import { afterEach, describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";

import type { ChangeEvent } from "../../lib/change-stream";
import type { LiveFeedState } from "../../lib/health";
import type { LiveFeed, LiveFeedOptions } from "./feed";
import { LIVE_FEED_BUFFER_MAX, liveFeedPipeline, startLiveFeed } from "./feed";
import type { LiveHubEvent } from "./hub";
import { LiveHub } from "./hub";
import type { LiveDoc, LiveRoute } from "./mapper";
import { idOf, keyOf } from "./mapper";
import { oid, until } from "./test-helpers";

class FakeStream extends EventEmitter {
	closed = false;
	readonly options: Record<string, unknown>;
	constructor(options: Record<string, unknown>) {
		super();
		this.options = options;
	}
	close() {
		this.closed = true;
		this.emit("close");
		return Promise.resolve();
	}
}

const controlled: string[] = [];
const notified: (string | null)[] = [];
const routes: LiveRoute[] = [
	{
		collection: "orders",
		hints: (doc) => [
			{ topic: "orders", users: [idOf(doc, "userId")] },
			{ topic: "admin-orders" },
		],
		name: "orders",
		needs: ["userId"],
		operations: ["insert", "update", "delete"],
	},
	{
		collection: "coinflips",
		fields: ["ended"],
		hints: (doc) => {
			const id = idOf(doc, "number");
			return [id ? { id, topic: "coinflips" } : { topic: "coinflips" }];
		},
		name: "coinflips",
		needs: ["number"],
		operations: ["insert", "update"],
	},
	{
		collection: "session",
		control: (event) => controlled.push(String(keyOf(event))),
		name: "control",
		operations: ["delete"],
	},
	{
		collection: "rcon",
		name: "wake",
		needs: ["serverId"],
		notify: (doc) => {
			notified.push(idOf(doc, "serverId"));
			throw new Error("a side effect that fails");
		},
		operations: ["insert", "update"],
	},
	{
		collection: "rcon",
		hints: () => [{ topic: "admin-rcon" }],
		name: "admin-rcon",
		operations: ["insert", "update"],
	},
];

const feeds: LiveFeed[] = [];
afterEach(async () => {
	controlled.length = 0;
	notified.length = 0;
	for (const feed of feeds.splice(0)) {
		// biome-ignore lint/performance/noAwaitInLoops: one feed per test
		await feed.close();
	}
});

function start(
	rows: Record<string, LiveDoc[]> = {},
	extra: Partial<LiveFeedOptions> = {}
) {
	const hub = new LiveHub();
	const opened: FakeStream[] = [];
	const states: LiveFeedState[] = [];
	const lookups: string[] = [];
	const feed = startLiveFeed({
		backoffInitialMs: 10,
		batchMs: 5,
		hub,
		lookup: (collection, ids) => {
			lookups.push(`${collection}:${ids.map(String).join(",")}`);
			return Promise.resolve(
				(rows[collection] ?? []).filter((row) =>
					ids.map(String).includes(String(row._id))
				)
			);
		},
		onState: (state) => states.push(state),
		routes,
		watch: (_pipeline, options) => {
			const stream = new FakeStream(options);
			opened.push(stream);
			return stream;
		},
		...extra,
	});
	feeds.push(feed);
	const published = (): LiveHubEvent[] =>
		(hub.since(0) ?? []).map((entry) => entry.event);
	return { feed, hub, lookups, opened, published, states };
}

let tokenSeq = 0;
const change = (
	coll: string,
	operationType: string,
	id: string,
	more: Partial<ChangeEvent> = {}
): ChangeEvent => {
	tokenSeq += 1;
	return {
		_id: { _data: `t${tokenSeq}` },
		documentKey: { _id: id },
		ns: { coll },
		operationType,
		...more,
	};
};

describe("what the feed asks MongoDB for", () => {
	test("the routes' changes, and of a document only the id fields they need", () => {
		const pipeline = liveFeedPipeline(routes, ["number", "userId"]);
		expect(pipeline.length).toBe(2);
		expect(Object.keys(pipeline[0] ?? {})).toEqual(["$match"]);
		expect(pipeline[1]).toEqual({
			$project: {
				_id: 1,
				documentKey: 1,
				fullDocument: { number: 1, userId: 1 },
				ns: 1,
				operationType: 1,
				"updateDescription.removedFields": 1,
				"updateDescription.updatedFields": 1,
			},
		});
		const match = JSON.stringify(pipeline[0]);
		for (const route of routes) {
			expect(match).toContain(`"ns.coll":"${route.collection}"`);
		}
		expect(match).toContain("updateDescription.updatedFields.ended");
	});
});

describe("changes become hints", () => {
	test("starting until the stream answers, then live", async () => {
		const { feed, opened, states } = start();
		expect(feed.state()).toBe("starting");
		opened[0]?.emit("resumeTokenChanged", { _data: "t0" });
		await feed.ready;
		expect(feed.state()).toBe("live");
		expect(states).toEqual(["live"]);
		expect(opened[0]?.options).toEqual({});
	});

	test("an insert carries its ids; an update is read once; each distinct hint of a batch is published once", async () => {
		const { feed, lookups, opened, published } = start({
			orders: [{ _id: oid(2), userId: oid(0xb) }],
		});
		const [stream] = opened;
		stream?.emit(
			"change",
			change("orders", "insert", oid(1), {
				fullDocument: { _id: oid(1), userId: oid(0xa) },
			})
		);
		stream?.emit("change", change("orders", "update", oid(2)));
		stream?.emit("change", change("orders", "update", oid(2)));
		stream?.emit("change", change("orders", "update", oid(1)));
		await feed.settled();
		expect(lookups).toEqual([`orders:${oid(2)}`]);
		expect(published()).toEqual([
			{
				audience: { kind: "users", userIds: [oid(0xa)] },
				kind: "hint",
				topic: "orders",
			},
			{ audience: { kind: "admin" }, kind: "hint", topic: "admin-orders" },
			{
				audience: { kind: "users", userIds: [oid(0xb)] },
				kind: "hint",
				topic: "orders",
			},
		]);
	});

	test("an update of a field no route watches, or of another collection, is ignored", async () => {
		const { feed, opened, published } = start({
			coinflips: [{ _id: oid(3), number: 9 }],
		});
		opened[0]?.emit(
			"change",
			change("coinflips", "update", oid(3), {
				updateDescription: { updatedFields: { viewCount: 4 } },
			})
		);
		opened[0]?.emit("change", change("unwatched", "insert", oid(4)));
		await feed.settled();
		expect(published()).toEqual([]);
		opened[0]?.emit(
			"change",
			change("coinflips", "update", oid(3), {
				updateDescription: { updatedFields: { ended: true } },
			})
		);
		await feed.settled();
		expect(published()).toEqual([
			{
				audience: { kind: "public" },
				id: "9",
				kind: "hint",
				topic: "coinflips",
			},
		]);
	});

	test("an own hint whose owner cannot be read is not published; the staff hint still is", async () => {
		const { feed, opened, published } = start();
		opened[0]?.emit("change", change("orders", "delete", oid(8)));
		await feed.settled();
		expect(published()).toEqual([
			{ audience: { kind: "admin" }, kind: "hint", topic: "admin-orders" },
		]);
	});

	test("a control route runs and publishes nothing", async () => {
		const { feed, opened, published } = start();
		opened[0]?.emit("change", change("session", "delete", oid(0x5e)));
		await feed.settled();
		expect(controlled).toEqual([oid(0x5e)]);
		expect(published()).toEqual([]);
	});

	test("a notify route gets the ids of the row, and its failure does not stop the hints", async () => {
		const { feed, opened, published } = start({
			rcon: [{ _id: oid(2), serverId: oid(0x52) }],
		});
		opened[0]?.emit(
			"change",
			change("rcon", "insert", oid(1), {
				fullDocument: { _id: oid(1), serverId: oid(0x51) },
			})
		);
		opened[0]?.emit("change", change("rcon", "update", oid(2)));
		await feed.settled();
		expect(notified).toEqual([oid(0x51), oid(0x52)]);
		expect(published()).toEqual([
			{ audience: { kind: "admin" }, kind: "hint", topic: "admin-rcon" },
		]);
	});

	test("a write storm is answered with one reset instead of an unbounded buffer", async () => {
		const { feed, opened, published } = start({}, { batchMs: 50 });
		for (let i = 0; i <= LIVE_FEED_BUFFER_MAX; i += 1) {
			opened[0]?.emit(
				"change",
				change("coinflips", "insert", oid(i), {
					fullDocument: { _id: oid(i), number: i },
				})
			);
		}
		await feed.settled();
		expect(published()).toEqual([{ kind: "reset" }]);
	});
});

describe("a lost stream", () => {
	test("goes down, reopens from the last token and needs no reset", async () => {
		const { feed, opened, published, states } = start();
		opened[0]?.emit("resumeTokenChanged", { _data: "start" });
		const last = change("orders", "insert", oid(1), {
			fullDocument: { _id: oid(1), userId: oid(0xa) },
		});
		opened[0]?.emit("change", last);
		opened[0]?.emit("error", new Error("network"));
		expect(feed.state()).toBe("down");
		expect(opened[0]?.closed).toBe(true);
		await until(() => opened.length === 2);
		expect(opened[1]?.options).toEqual({ resumeAfter: last._id });
		expect(feed.state()).toBe("down");
		opened[1]?.emit("resumeTokenChanged", last._id);
		expect(feed.state()).toBe("live");
		expect(states).toEqual(["live", "down", "live"]);
		expect(feed.restarts()).toBe(1);
		await feed.settled();
		expect(published().some((event) => event.kind === "reset")).toBe(false);
		expect(published().length).toBe(2);
	});

	test("history lost: reopens without a token and tells every client to refetch", async () => {
		const { feed, hub, opened, published } = start();
		opened[0]?.emit("resumeTokenChanged", { _data: "start" });
		opened[0]?.emit(
			"error",
			Object.assign(new Error("resume point no longer in the oplog"), {
				code: 286,
			})
		);
		await until(() => opened.length === 2);
		expect(opened[1]?.options).toEqual({});
		expect(hub.head()).toBe(0);
		opened[1]?.emit("resumeTokenChanged", { _data: "fresh" });
		expect(published()).toEqual([{ kind: "reset" }]);
		expect(feed.state()).toBe("live");
	});

	test("a stream that closes by itself is reopened too", async () => {
		const { feed, opened, states } = start();
		opened[0]?.emit("resumeTokenChanged", { _data: "start" });
		opened[0]?.emit("close");
		expect(feed.state()).toBe("down");
		await until(() => opened.length === 2);
		opened[1]?.emit("resumeTokenChanged", { _data: "again" });
		expect(states).toEqual(["live", "down", "live"]);
	});

	test("no change stream at all: down, retrying with back-off, never live", async () => {
		let attempts = 0;
		const { feed, states } = start(
			{},
			{
				watch: () => {
					attempts += 1;
					throw new Error(
						"The $changeStream stage is only supported on replica sets"
					);
				},
			}
		);
		await feed.ready;
		expect(feed.state()).toBe("down");
		await until(() => attempts >= 3);
		expect(states).toEqual(["down"]);
	});

	test("close stops the stream and the retries", async () => {
		const { feed, opened, states } = start();
		opened[0]?.emit("resumeTokenChanged", { _data: "start" });
		await feed.close();
		expect(feed.state()).toBe("stopped");
		expect(opened[0]?.closed).toBe(true);
		expect(states).toEqual(["live", "stopped"]);
		await new Promise((resolve) => setTimeout(resolve, 40));
		expect(opened.length).toBe(1);
	});
});
