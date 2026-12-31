// Job change stream (watcher.ts) against the local replica set, plus its
// pure route helpers and the reopen strategy with a fake stream.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { EventEmitter } from "node:events";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { GameRevCursorModel, mongoose } = await import("@hype/db");
await import("../../services");
const {
	JOB_STREAM_CURSOR_PREFIX,
	jobStreamPipeline,
	routeAccepts,
	routeSignature,
	startJobStream,
} = await import("./watcher");
const { until } = await import("../test-helpers");

type ChangeEvent = import("../../lib/change-stream").ChangeEvent;
type StreamRoute = import("./watcher").StreamRoute;

const COLL = "job_stream_test_docs";
const docs = () => {
	const { db } = mongoose.connection;
	if (!db) {
		throw new Error("no db");
	}
	return db.collection(COLL);
};

beforeAll(async () => {
	await resetTestDatabase();
	await GameRevCursorModel.init();
	await docs()
		.drop()
		.catch(() => undefined);
	await mongoose.connection.db?.createCollection(COLL);
}, 60_000);

beforeEach(async () => {
	await docs().deleteMany({});
	await GameRevCursorModel.deleteMany({});
});

afterAll(async () => {
	await docs()
		.drop()
		.catch(() => undefined);
	await clearTestDatabase();
	await mongoose.disconnect();
});

/** A route that records what it receives. */
function recorder(overrides: Partial<StreamRoute> = {}) {
	const seen: ChangeEvent[] = [];
	let freshStarts = 0;
	const route: StreamRoute = {
		collection: COLL,
		fields: ["dueAt"],
		name: "test",
		onChanges: (changes) => {
			seen.push(...changes);
			return Promise.resolve();
		},
		onFreshStart: () => {
			freshStarts += 1;
			return Promise.resolve();
		},
		operations: ["insert", "update", "delete"],
		...overrides,
	};
	return { freshStarts: () => freshStarts, route, seen };
}

describe("route helpers", () => {
	const route: StreamRoute = {
		collection: "giveaways",
		fields: ["endsAt", "status"],
		name: "arm:giveaways",
		onChanges: () => Promise.resolve(),
		operations: ["insert", "update", "delete"],
	};

	test("routeAccepts: collection, operation and touched fields", () => {
		const update = (fields: Record<string, unknown>, removed: string[] = []) =>
			({
				_id: 1,
				ns: { coll: "giveaways" },
				operationType: "update",
				updateDescription: { removedFields: removed, updatedFields: fields },
			}) as ChangeEvent;
		expect(routeAccepts(route, update({ endsAt: new Date() }))).toBe(true);
		expect(routeAccepts(route, update({ "status.x": 1 }))).toBe(true);
		expect(routeAccepts(route, update({}, ["endsAt"]))).toBe(true);
		expect(routeAccepts(route, update({ entryCount: 3 }))).toBe(false);
		expect(
			routeAccepts(route, {
				_id: 1,
				ns: { coll: "other" },
				operationType: "insert",
			})
		).toBe(false);
		expect(
			routeAccepts(route, {
				_id: 1,
				ns: { coll: "giveaways" },
				operationType: "replace",
			})
		).toBe(false);
	});

	test("the signature changes with the routes; the pipeline filters by collection", () => {
		const other = { ...route, fields: ["endsAt"] };
		expect(routeSignature([route])).toBe(routeSignature([route]));
		expect(routeSignature([route])).not.toBe(routeSignature([other]));
		const text = JSON.stringify(jobStreamPipeline([route]));
		expect(text).toContain('"ns.coll":"giveaways"');
		expect(text).toContain("updateDescription.updatedFields.endsAt");
	});
});

describe("startJobStream (replica set)", () => {
	test("delivers matching changes, skips untouched fields, saves the resume token", async () => {
		const rec = recorder();
		const stream = await startJobStream([rec.route]);
		expect(stream).not.toBeNull();
		await stream?.ready();
		const { insertedId } = await docs().insertOne({ dueAt: new Date(), n: 1 });
		await docs().updateOne({ _id: insertedId }, { $set: { n: 2 } });
		await docs().updateOne(
			{ _id: insertedId },
			{ $set: { dueAt: new Date() } }
		);
		await docs().deleteOne({ _id: insertedId });
		await until(() => rec.seen.length >= 3);
		await stream?.settled();
		expect(rec.freshStarts()).toBe(1);
		expect(rec.seen.map((c) => c.operationType)).toEqual([
			"insert",
			"update",
			"delete",
		]);
		expect(stream?.state()).toBe("running");
		const cursor = await GameRevCursorModel.findOne({
			key: { $regex: `^${JOB_STREAM_CURSOR_PREFIX}` },
		}).lean();
		expect(cursor?.resumeToken).toBeDefined();
		await stream?.close();
		expect(stream?.state()).toBe("unavailable");
	});

	test("delivers a write inside a watched field, set or removed", async () => {
		const rec = recorder({ fields: ["look"], operations: ["update"] });
		const stream = await startJobStream([rec.route]);
		await stream?.ready();
		const { insertedId } = await docs().insertOne({
			look: { hat: "a", theme: "a" },
			lookout: { hat: "a" },
		});
		const update = (change: Record<string, unknown>) =>
			docs().updateOne({ _id: insertedId }, change);
		await update({ $set: { "look.theme": "b" } });
		await update({ $set: { "lookout.hat": "b" } });
		await update({ $unset: { "look.hat": 1 } });
		await update({ $set: { look: { theme: "c" } } });
		await until(() => rec.seen.length >= 3);
		await stream?.settled();
		expect(rec.seen.map((c) => c.updateDescription?.updatedFields)).toEqual([
			{ "look.theme": "b" },
			{},
			{ look: { theme: "c" } },
		]);
		expect(rec.seen[1]?.updateDescription?.removedFields).toEqual(["look.hat"]);
		await stream?.close();
	});

	test("a restart resumes after the saved token: changes made while down arrive", async () => {
		const first = recorder();
		const stream = await startJobStream([first.route]);
		await stream?.ready();
		await docs().insertOne({ dueAt: new Date(), n: "before" });
		await until(() => first.seen.length === 1);
		await stream?.close();

		// Written while no scheduler runs.
		await docs().insertOne({ dueAt: new Date(), n: "while-down" });

		const second = recorder();
		const again = await startJobStream([second.route]);
		await until(() => second.seen.length === 1);
		await again?.settled();
		expect(second.seen[0]?.fullDocument?.n).toBe("while-down");
		// Resumed: no catch-up needed.
		expect(second.freshStarts()).toBe(0);
		await again?.close();
	});

	test("changed routes start fresh (catch-up) and drop the old cursor", async () => {
		const a = recorder();
		const one = await startJobStream([a.route]);
		await one?.ready();
		await docs().insertOne({ dueAt: new Date() });
		await until(() => a.seen.length === 1);
		await one?.close();
		const b = recorder({ fields: ["dueAt", "status"] });
		const two = await startJobStream([b.route]);
		await two?.ready();
		await two?.settled();
		expect(b.freshStarts()).toBe(1);
		expect(
			await GameRevCursorModel.countDocuments({
				key: { $regex: `^${JOB_STREAM_CURSOR_PREFIX}` },
			})
		).toBeLessThanOrEqual(1);
		await two?.close();
	});

	test("a failing route does not stop the others", async () => {
		const good = recorder({ name: "good" });
		const bad = recorder({
			name: "bad",
			onChanges: () => Promise.reject(new Error("route bug")),
		});
		const stream = await startJobStream([bad.route, good.route]);
		await stream?.ready();
		await docs().insertOne({ dueAt: new Date() });
		await until(() => good.seen.length === 1);
		await stream?.close();
	});
});

describe("reopen with back-off (fake stream)", () => {
	class FakeStream extends EventEmitter {
		closed = false;
		close() {
			this.closed = true;
			this.emit("close");
			return Promise.resolve();
		}
	}

	test("an error closes the stream, reports it down and reopens it", async () => {
		const opened: FakeStream[] = [];
		const states: boolean[] = [];
		const rec = recorder();
		const stream = await startJobStream([rec.route], {
			backoffInitialMs: 20,
			onState: (up) => states.push(up),
			watch: () => {
				const s = new FakeStream();
				opened.push(s);
				return s;
			},
		});
		opened[0]?.emit("resumeTokenChanged", { _data: "t1" });
		await stream?.ready();
		expect(states).toEqual([true]);
		opened[0]?.emit("error", new Error("network"));
		expect(stream?.state()).toBe("unavailable");
		await until(() => opened.length === 2, 2000);
		opened[1]?.emit("change", {
			_id: { _data: "t2" },
			documentKey: { _id: 1 },
			ns: { coll: COLL },
			operationType: "insert",
		});
		await until(() => rec.seen.length === 1);
		expect(states).toEqual([true, false, true]);
		await stream?.close();
	});

	test("history lost: the token is dropped and the routes catch up", async () => {
		const opened: FakeStream[] = [];
		const rec = recorder();
		const stream = await startJobStream([rec.route], {
			backoffInitialMs: 20,
			watch: () => {
				const s = new FakeStream();
				opened.push(s);
				return s;
			},
		});
		opened[0]?.emit("change", {
			_id: { _data: "t1" },
			documentKey: { _id: 1 },
			ns: { coll: COLL },
			operationType: "insert",
		});
		await stream?.settled();
		expect(rec.freshStarts()).toBe(1);
		opened[0]?.emit(
			"error",
			Object.assign(new Error("resume point no longer in the oplog"), {
				code: 286,
			})
		);
		await until(() => opened.length === 2, 2000);
		await stream?.settled();
		expect(rec.freshStarts()).toBe(2);
		await stream?.close();
	});
});
