// The game rev watcher applies change-stream events in batches: one key
// lookup per collection, one SteamID resolution and one coalesced bulkWrite
// per batch, and one resume-token checkpoint per batch — so a write burst
// drains quickly instead of queuing per-change round trips.
import { beforeAll, describe, expect, test } from "bun:test";

import {
	GamePlayerRevModel,
	GameRevCursorModel,
	mongoose,
	ProfileModel,
} from "@hype/db";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { registerRevWatch } from "./registry";
import { applyChanges, type ChangeEvent } from "./rev-changes";
import { enableBeforeImages } from "./rev-recovery";
import { type RevWatcher, startRevWatcher } from "./rev-watcher";

const COLL = "rev_watch_test_docs";
const BY_USER = "rev_watch_test_by_user";
const OWNED = "rev_watch_test_owned";
const WORN = "rev_watch_test_worn";

let app: App;

beforeAll(async () => {
	// The shared game test database (game suites run in one process).
	app = await setupGameTests();
	await clearGameDb();
	const { db } = mongoose.connection;
	await db?.createCollection(COLL).catch(() => undefined);
	await db?.createCollection(BY_USER).catch(() => undefined);
	await db
		?.collection(OWNED)
		.drop()
		.catch(() => undefined);
	registerRevWatch({
		collection: COLL,
		fields: ["credits"],
		keyOf: (doc) =>
			typeof doc.steamId === "string" ? { steamId: doc.steamId } : null,
		sections: ["wallet"],
	});
	registerRevWatch({
		collection: BY_USER,
		keyOf: (doc) =>
			doc.recipientId ? { userId: String(doc.recipientId) } : null,
		sections: ["social"],
	});
	registerRevWatch({
		beforeImage: true,
		collection: OWNED,
		keyOf: (doc) =>
			typeof doc.steamId === "string" ? { steamId: doc.steamId } : null,
		sections: ["inventory"],
	});
	registerRevWatch({
		collection: WORN,
		ignoreFields: ["updatedAt", "weapon.durability"],
		keyOf: (doc) =>
			typeof doc.steamId === "string" ? { steamId: doc.steamId } : null,
		sections: ["inventory"],
	});
}, 60_000);

const ts = (t: number, i: number) => new mongoose.mongo.Timestamp({ i, t });

describe("applyChanges", () => {
	test("looks updated documents up, resolves user ids, keeps the highest rev", async () => {
		const { db } = mongoose.connection;
		if (!db) {
			throw new Error("no db");
		}
		const userId = new mongoose.Types.ObjectId();
		await ProfileModel.create({
			name: "Rev",
			steamId: "76561198000000777",
			userId,
		});
		const doc = await db
			.collection(COLL)
			.insertOne({ credits: 1, steamId: "76561198000000555" });
		const note = await db
			.collection(BY_USER)
			.insertOne({ recipientId: userId });
		const update = (id: unknown, coll: string, rev: number): ChangeEvent => ({
			_id: { rev },
			clusterTime: ts(1_800_000_000, rev),
			documentKey: { _id: id },
			ns: { coll },
			operationType: "update",
			updateDescription: { updatedFields: { credits: rev } },
		});
		const touched = await applyChanges([
			update(doc.insertedId, COLL, 7),
			update(doc.insertedId, COLL, 3),
			update(note.insertedId, BY_USER, 5),
			// Fields the watch does not care about are ignored.
			{
				...update(doc.insertedId, COLL, 9),
				updateDescription: { updatedFields: { name: "x" } },
			},
		]);
		expect(touched).toBe(2);
		const revs = await GamePlayerRevModel.find({}).lean();
		const byId = new Map(revs.map((r) => [r.steamId, r.revs]));
		expect(byId.get("76561198000000555")).toMatchObject({
			wallet: "1800000000000007",
		});
		expect(byId.get("76561198000000777")).toMatchObject({
			social: "1800000000000005",
		});
	});
});

describe("ignoreFields", () => {
	test("an update of only those fields bumps nothing, any other does", async () => {
		const { db } = mongoose.connection;
		if (!db) {
			throw new Error("no db");
		}
		const steamId = "76561198000000666";
		const doc = await db.collection(WORN).insertOne({ steamId });
		const update = (
			rev: number,
			updateDescription: ChangeEvent["updateDescription"]
		): ChangeEvent => ({
			_id: { rev },
			clusterTime: ts(1_800_000_050, rev),
			documentKey: { _id: doc.insertedId },
			ns: { coll: WORN },
			operationType: "update",
			updateDescription,
		});
		const worn = { updatedAt: new Date(), "weapon.durability": 12 };
		expect(await applyChanges([update(1, { updatedFields: worn })])).toBe(0);
		expect(
			await applyChanges([
				update(2, { removedFields: ["wrap"], updatedFields: worn }),
			])
		).toBe(1);
		expect(
			await applyChanges([
				update(3, { updatedFields: { ...worn, favourite: true } }),
			])
		).toBe(1);
	});
});

describe("beforeImage watches", () => {
	const owner = (steamId: string) =>
		GamePlayerRevModel.findOne({ steamId }).lean();

	test("a delete bumps the owner from the pre-image; without one nothing", async () => {
		const id = new mongoose.Types.ObjectId();
		const touched = await applyChanges([
			{
				_id: { d: 1 },
				clusterTime: ts(1_800_000_100, 1),
				documentKey: { _id: id },
				fullDocumentBeforeChange: { _id: id, steamId: "76561198000000901" },
				ns: { coll: OWNED },
				operationType: "delete",
			},
			{
				_id: { d: 2 },
				clusterTime: ts(1_800_000_100, 2),
				documentKey: { _id: new mongoose.Types.ObjectId() },
				ns: { coll: OWNED },
				operationType: "delete",
			},
			// Watches without beforeImage ignore deletes.
			{
				_id: { d: 3 },
				clusterTime: ts(1_800_000_100, 3),
				documentKey: { _id: id },
				fullDocumentBeforeChange: { _id: id, steamId: "76561198000000902" },
				ns: { coll: COLL },
				operationType: "delete",
			},
		]);
		expect(touched).toBe(1);
		expect((await owner("76561198000000901"))?.revs).toMatchObject({
			inventory: "1800000100000001",
		});
		expect(await owner("76561198000000902")).toBeNull();
	});

	test("an owner change bumps the previous and the new owner", async () => {
		const id = new mongoose.Types.ObjectId();
		await applyChanges([
			{
				_id: { t: 1 },
				clusterTime: ts(1_800_000_200, 4),
				documentKey: { _id: id },
				fullDocument: { _id: id, steamId: "76561198000000904" },
				fullDocumentBeforeChange: { _id: id, steamId: "76561198000000903" },
				ns: { coll: OWNED },
				operationType: "update",
				updateDescription: { updatedFields: { steamId: "76561198000000904" } },
			},
		]);
		for (const steamId of ["76561198000000903", "76561198000000904"]) {
			// biome-ignore lint/performance/noAwaitInLoops: two players
			expect((await owner(steamId))?.revs).toMatchObject({
				inventory: "1800000200000004",
			});
		}
	});

	test("the watcher enables pre-images and bumps the previous owner on delete and trade", async () => {
		const { db } = mongoose.connection;
		if (!db) {
			throw new Error("no db");
		}
		const errors: string[] = [];
		const watcher = (await startRevWatcher((msg, err) => {
			errors.push(`${msg}: ${String(err)}`);
		})) as RevWatcher;
		const [info] = await db.listCollections({ name: OWNED }).toArray();
		expect(
			(info as { options?: Record<string, unknown> } | undefined)?.options
				?.changeStreamPreAndPostImages
		).toEqual({ enabled: true });
		await watcher.ready();
		const seller = "76561198000000911";
		const trader = "76561198000000912";
		const partner = "76561198000000913";
		const { insertedIds } = await db
			.collection(OWNED)
			.insertMany([{ steamId: seller }, { steamId: trader }]);
		await new Promise((r) => setTimeout(r, 400));
		const before = await Promise.all([seller, trader].map(owner));
		await db.collection(OWNED).deleteOne({ _id: insertedIds[0] });
		await db
			.collection(OWNED)
			.updateOne({ _id: insertedIds[1] }, { $set: { steamId: partner } });
		const started = Date.now();
		let after = before;
		while (Date.now() - started < 10_000) {
			// biome-ignore lint/performance/noAwaitInLoops: polling until applied
			after = await Promise.all([seller, trader].map(owner));
			if (
				after.every(
					(a, i) =>
						(a?.revs?.inventory ?? "") > (before[i]?.revs?.inventory ?? "")
				) &&
				(await owner(partner))
			) {
				break;
			}
			await new Promise((r) => setTimeout(r, 100));
		}
		await watcher.close();
		after.forEach((a, i) => {
			expect(a?.revs?.inventory ?? "").not.toBe("");
			expect(
				(a?.revs?.inventory ?? "") > (before[i]?.revs?.inventory ?? "")
			).toBe(true);
		});
		expect((await owner(partner))?.revs?.inventory).toBeTruthy();
		expect(errors).toEqual([]);
	}, 60_000);

	test("a transaction left open by a crash does not hold up the start", async () => {
		const { db } = mongoose.connection;
		if (!db) {
			throw new Error("no db");
		}
		await enableBeforeImages();
		const errors: string[] = [];
		const session = await mongoose.connection.startSession();
		try {
			session.startTransaction();
			await db
				.collection(OWNED)
				.insertOne({ steamId: "76561198000000914" }, { session });
			const started = Date.now();
			await enableBeforeImages((msg) => errors.push(msg));
			expect(Date.now() - started).toBeLessThan(5000);
		} finally {
			await session.abortTransaction();
			await session.endSession();
		}
		expect(errors).toEqual([]);
	}, 30_000);
});

describe("startRevWatcher", () => {
	test("drains a burst in batches with one checkpoint per batch", async () => {
		const { db } = mongoose.connection;
		if (!db) {
			throw new Error("no db");
		}
		const errors: string[] = [];
		const watcher = (await startRevWatcher((msg, err) => {
			errors.push(`${msg}: ${String(err)}`);
		})) as RevWatcher;
		expect(watcher).toBeTruthy();
		// Write only once the change stream is established (no fixed warm-up).
		await watcher.ready();
		const N = 1200;
		const steamIds = Array.from({ length: N }, (_, i) =>
			String(76_561_199_000_000_000n + BigInt(i))
		);
		await db.command({ profile: 2 });
		const { insertedIds } = await db
			.collection(COLL)
			.insertMany(steamIds.map((steamId) => ({ credits: 0, steamId })));
		await db.collection(COLL).bulkWrite(
			Object.values(insertedIds).map((_id) => ({
				updateOne: { filter: { _id }, update: { $inc: { credits: 5 } } },
			}))
		);
		const started = Date.now();
		let done = 0;
		while (Date.now() - started < 20_000) {
			// biome-ignore lint/performance/noAwaitInLoops: polling until drained
			done = await GamePlayerRevModel.countDocuments({
				steamId: { $in: steamIds },
			});
			if (done === N && watcher.lag().pending === 0) {
				break;
			}
			await new Promise((r) => setTimeout(r, 100));
		}
		await db.command({ profile: 0 });
		expect(done).toBe(N);
		expect(Date.now() - started).toBeLessThan(10_000);
		expect(watcher.lag()).toMatchObject({ lagMs: 0, pending: 0 });
		const checkpoints = await db.collection("system.profile").countDocuments({
			ns: `${db.databaseName}.game_rev_cursors`,
			op: "update",
		});
		await db.collection("system.profile").drop();
		// 2 × N changes; the old watcher wrote one checkpoint per change.
		expect(checkpoints).toBeLessThan((2 * N) / 20);
		expect(checkpoints).toBeGreaterThanOrEqual(1);
		const cursor = await GameRevCursorModel.findOne({
			key: "game-revs",
		}).lean();
		expect(cursor?.resumeToken).toBeTruthy();
		await watcher.close();
		expect(watcher.state()).toBe("unavailable");
		expect(errors).toEqual([]);
	}, 60_000);
});

describe("game event transactions (soak-rev-echo-snapshot-storm)", () => {
	const lsid = { id: new mongoose.mongo.Binary(Buffer.alloc(16, 7), 4) };
	const steamId = "76561198000000955";

	test("sections the event announced (hot or touched) are not bumped again", async () => {
		const { db } = mongoose.connection;
		if (!db) {
			throw new Error("no db");
		}
		const doc = await db.collection(COLL).insertOne({ credits: 1, steamId });
		const write = (txnNumber: number | undefined, i: number): ChangeEvent => ({
			_id: { i },
			clusterTime: ts(1_800_000_300, i),
			documentKey: { _id: doc.insertedId },
			ns: { coll: COLL },
			operationType: "update",
			...(txnNumber === undefined ? {} : { lsid, txnNumber }),
			updateDescription: { updatedFields: { credits: i } },
		});
		const gameEvent = (
			txnNumber: number,
			i: number,
			fields: Record<string, unknown>
		): ChangeEvent => ({
			_id: { g: i },
			clusterTime: ts(1_800_000_300, i),
			documentKey: { _id: new mongoose.Types.ObjectId() },
			lsid,
			ns: { coll: "game_events" },
			operationType: "update",
			txnNumber,
			updateDescription: { updatedFields: fields },
		});
		// Hot-only wallet change of the event's own transaction: no bump.
		expect(
			await applyChanges([
				write(1, 1),
				gameEvent(1, 1, { hotSections: [{ sections: ["wallet"], steamId }] }),
			])
		).toBe(0);
		// Touched sections were announced with the response's revs: no bump.
		expect(
			await applyChanges([
				write(2, 2),
				gameEvent(2, 2, { touched: [{ sections: ["wallet"], steamId }] }),
			])
		).toBe(0);
		// Another player's section, or a write outside that transaction: bumped.
		expect(
			await applyChanges([
				write(3, 3),
				gameEvent(3, 3, {
					hotSections: [{ sections: ["wallet"], steamId: "76561198000000956" }],
				}),
				write(undefined, 4),
			])
		).toBe(1);
		const rev = await GamePlayerRevModel.findOne({ steamId }).lean();
		expect(rev?.revs).toMatchObject({ wallet: "1800000300000004" });
	});

	test("a stat counter flush does not make the watcher re-announce stats", async () => {
		const errors: string[] = [];
		const watcher = (await startRevWatcher((msg, err) => {
			errors.push(`${msg}: ${String(err)}`);
		})) as RevWatcher;
		await watcher.ready();
		const sim = await createSimServer(app);
		const player = "76561198000000957";
		sim.connect(player, undefined, sim.now() - 15);
		await sim.heartbeat();
		await sim.drain();
		const settle = async () => {
			const started = Date.now();
			await new Promise((r) => setTimeout(r, 300));
			while (watcher.lag().pending > 0 && Date.now() - started < 10_000) {
				// biome-ignore lint/performance/noAwaitInLoops: polling until drained
				await new Promise((r) => setTimeout(r, 100));
			}
		};
		await settle();
		const before = (
			await GamePlayerRevModel.findOne({ steamId: player }).lean()
		)?.revs as Record<string, string> | undefined;
		sim.counter(player, "stat:kills", 3);
		sim.flushCounters(player);
		const out = await sim.flush();
		expect([...out.results.values()].map((r) => r.status)).toEqual(["applied"]);
		expect(out.responses[0]?.body?.hot[player]).toBeTruthy();
		await settle();
		const after = (await GamePlayerRevModel.findOne({ steamId: player }).lean())
			?.revs as Record<string, string> | undefined;
		await watcher.close();
		expect(after?.stats ?? "").toBe(before?.stats ?? "");
		expect(errors).toEqual([]);
	}, 60_000);
});
