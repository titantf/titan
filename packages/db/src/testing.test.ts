// The shared test-database helpers: per-process names (concurrent runs and
// --parallel workers never share a database), reset = clean + every index
// built and awaited (reused file after file instead of drop + rebuild), and
// the sweeper that drops only databases of exited processes of this host.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { hostname } from "node:os";
import { sleep } from "bun";

import { createDb, mongoose } from "./index";
import { IdempotencyRecordModel } from "./models";
import { LedgerEntryModel, ProfileModel } from "./models/core";
import {
	clearTestDatabase,
	resetTestDatabase,
	sweepTestDatabases,
	TEST_DB_OWNER_COLLECTION,
	testDatabaseName,
	testDatabaseUrl,
} from "./testing";

const DATABASE_URL = testDatabaseUrl("db_testing");
const MODELS = [ProfileModel, LedgerEntryModel, IdempotencyRecordModel];
const DEAD_PID = 2_147_483_000; // above Linux pid_max: never alive
// Owner host of the sweep fixtures. The server preload and test-run.ts
// sweep this host in parallel (turbo), so fixtures marked with the real
// host could be taken by them first. Only the sweeps below match this one.
const SWEEP_HOST = `sweep-fixture-${process.pid}`;
const BAD_SCOPE = /scope/;
const REFUSED = /hype_test_/;

beforeAll(async () => {
	await createDb(
		{ DATABASE_URL, NODE_ENV: "test" },
		{ appName: "db-testing-test" }
	);
}, 60_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});

const indexNames = async (model: { collection: mongoose.Collection }) =>
	(await model.collection.listIndexes().toArray()).map((i) => i.name).sort();

describe("test database names", () => {
	test("are unique per process and keep the hype_test prefix", () => {
		expect(testDatabaseName("server")).toBe(`hype_test_server_p${process.pid}`);
		expect(testDatabaseName("server", 42)).toBe("hype_test_server_p42");
		expect(() => testDatabaseName("Bad-Scope")).toThrow(BAD_SCOPE);
		expect(new URL(DATABASE_URL).pathname).toBe(
			`/hype_test_db_testing_p${process.pid}`
		);
		expect(new URL(DATABASE_URL).searchParams.get("replicaSet")).toBe("rs0");
	});

	test("an override must name a hype_test database", () => {
		const url = "mongodb://127.0.0.1:27017/hype_test_mine?replicaSet=rs0";
		expect(testDatabaseUrl("x", url)).toBe(url);
		expect(() =>
			testDatabaseUrl("x", "mongodb://127.0.0.1:27017/hype?replicaSet=rs0")
		).toThrow(REFUSED);
	});
});

describe("createDb under NODE_ENV=test", () => {
	test("starts no background index builds or collection creation", () => {
		expect(mongoose.connection.config.autoIndex).toBe(false);
		expect(mongoose.connection.config.autoCreate).toBe(false);
	});
});

describe("resetTestDatabase", () => {
	test("builds every index before returning, then reuses them", async () => {
		await resetTestDatabase(mongoose.connection, MODELS);
		const declared = ProfileModel.schema.indexes().length + 1; // + _id
		expect((await indexNames(ProfileModel)).length).toBe(declared);
		// The unique index guards writes right away (no background race).
		const userId = new mongoose.Types.ObjectId();
		await ProfileModel.create({ steamId: "76561198000000001", userId });
		await expect(
			ProfileModel.create({ steamId: "76561198000000001", userId })
		).rejects.toThrow();
		expect(
			await mongoose.connection
				.collection(TEST_DB_OWNER_COLLECTION)
				.findOne({ _id: "owner" as never })
		).toMatchObject({ host: hostname(), pid: process.pid });

		// Second reset: documents gone, indexes kept, a dropped one rebuilt.
		const before = await indexNames(LedgerEntryModel);
		const victim = before.find((n) => n !== "_id_") as string;
		await LedgerEntryModel.collection.dropIndex(victim);
		await resetTestDatabase(mongoose.connection, MODELS);
		expect(await ProfileModel.countDocuments()).toBe(0);
		expect(await indexNames(LedgerEntryModel)).toEqual(before);
		expect(await indexNames(ProfileModel)).toHaveLength(declared);
	}, 60_000);

	test("ensures only the models whose collection changed since the last reset", async () => {
		const ensured: string[] = [];
		const models = MODELS.map((model) => ({
			collection: model.collection,
			createIndexes: () => {
				ensured.push(model.modelName);
				return model.createIndexes();
			},
			modelName: model.modelName,
			schema: model.schema,
		}));
		const reset = async () => {
			ensured.length = 0;
			await resetTestDatabase(mongoose.connection, models);
			return [...ensured];
		};
		await reset();
		expect(await reset()).toEqual([]);

		const name = LedgerEntryModel.modelName;
		await LedgerEntryModel.collection.createIndex({ extra: 1 });
		expect(await reset()).toEqual([name]);
		await LedgerEntryModel.collection.drop();
		expect(await reset()).toEqual([name]);
		expect(await indexNames(LedgerEntryModel)).toHaveLength(
			LedgerEntryModel.schema.indexes().length + 1
		);
		expect(await reset()).toEqual([]);
		await mongoose.connection.dropDatabase();
		expect(await reset()).toHaveLength(MODELS.length);
	}, 60_000);

	test("rebuilds the database when an index definition changed", async () => {
		await resetTestDatabase(mongoose.connection, MODELS);
		const [definition, options] =
			IdempotencyRecordModel.schema.indexes()[0] ?? [];
		const key = (definition ?? {}) as Record<string, 1 | -1>;
		const name = Object.entries(key)
			.map(([k, v]) => `${k}_${v}`)
			.join("_");
		await IdempotencyRecordModel.collection.dropIndex(
			(options?.name as string | undefined) ?? name
		);
		// Same name, different options: createIndexes fails with a conflict.
		await IdempotencyRecordModel.collection.createIndex(key, {
			name: (options?.name as string | undefined) ?? name,
			sparse: true,
		});
		await resetTestDatabase(mongoose.connection, MODELS);
		const rebuilt = await IdempotencyRecordModel.collection
			.listIndexes()
			.toArray();
		expect(rebuilt.some((i) => i.sparse === true)).toBe(false);
	}, 60_000);

	test("drops the database only after every index build has ended", async () => {
		let calls = 0;
		let slowBuildEnded = false;
		let endedBeforeRebuild = false;
		await resetTestDatabase(mongoose.connection, [
			{
				createIndexes: () => {
					calls += 1;
					if (calls === 1) {
						return Promise.reject(new Error("index conflict"));
					}
					endedBeforeRebuild = slowBuildEnded;
					return Promise.resolve();
				},
			},
			{
				createIndexes: async () => {
					await sleep(100);
					slowBuildEnded = true;
				},
			},
		]);
		expect(calls).toBe(2);
		expect(endedBeforeRebuild).toBe(true);
	}, 60_000);

	test("clearTestDatabase keeps the owner marker", async () => {
		await ProfileModel.create({
			steamId: "76561198000000002",
			userId: new mongoose.Types.ObjectId(),
		});
		await clearTestDatabase();
		expect(await ProfileModel.countDocuments()).toBe(0);
		expect(
			await mongoose.connection
				.collection(TEST_DB_OWNER_COLLECTION)
				.countDocuments()
		).toBe(1);
	});
});

describe("sweepTestDatabases", () => {
	const client = () => mongoose.connection.getClient();
	const seed = async (name: string, owner: Record<string, unknown> | null) => {
		const db = client().db(name);
		// The names are fixed: a run that was cut off on this MongoDB left them behind.
		await db.dropDatabase();
		await db.collection("probe").insertOne({ at: new Date() });
		if (owner) {
			await db
				.collection<{ _id: string }>(TEST_DB_OWNER_COLLECTION)
				.insertOne({ _id: "owner", ...owner });
		}
	};
	const exists = async (name: string) => {
		const { databases } = await client()
			.db("admin")
			.admin()
			.listDatabases({ nameOnly: true });
		return databases.some((d) => d.name === name);
	};

	test("drops only databases of exited processes of this host", async () => {
		const dead = testDatabaseName("sweep_dead", DEAD_PID);
		const alive = testDatabaseName("sweep_alive", process.ppid);
		const otherHost = testDatabaseName("sweep_host", DEAD_PID + 1);
		const unmarked = testDatabaseName("sweep_unmarked", DEAD_PID + 2);
		await seed(dead, { host: SWEEP_HOST, pid: DEAD_PID });
		await seed(alive, { host: SWEEP_HOST, pid: process.ppid });
		await seed(otherHost, { host: "elsewhere", pid: DEAD_PID + 1 });
		await seed(unmarked, null);
		try {
			const dropped = await sweepTestDatabases(client(), { host: SWEEP_HOST });
			expect(dropped).toContain(dead);
			expect(await exists(dead)).toBe(false);
			expect(await exists(alive)).toBe(true);
			expect(await exists(otherHost)).toBe(true);
			expect(await exists(unmarked)).toBe(true);
			// The current process's own database is never swept.
			expect(await exists(new URL(DATABASE_URL).pathname.slice(1))).toBe(true);
		} finally {
			await Promise.all(
				[dead, alive, otherHost, unmarked].map((n) =>
					client().db(n).dropDatabase()
				)
			);
		}
	}, 60_000);

	test("with a pid, drops only that exited process's databases", async () => {
		const mine = testDatabaseName("sweep_mine", DEAD_PID + 3);
		const other = testDatabaseName("sweep_other", DEAD_PID + 4);
		await seed(mine, { host: SWEEP_HOST, pid: DEAD_PID + 3 });
		await seed(other, { host: SWEEP_HOST, pid: DEAD_PID + 4 });
		try {
			const dropped = await sweepTestDatabases(client(), {
				host: SWEEP_HOST,
				pid: DEAD_PID + 3,
			});
			expect(dropped).toEqual([mine]);
			expect(await exists(other)).toBe(true);
		} finally {
			await Promise.all(
				[mine, other].map((n) => client().db(n).dropDatabase())
			);
		}
	}, 60_000);
});
