// Partial unique indexes must serve plain equality / $in lookups. A
// `{ $type: … }` partial filter is not implied by `{ field: value }`, so the
// planner fell back to a COLLSCAN for every legacyId / steamId lookup.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { createDb, mongoose } from "../index";
import { UserModel } from "../models/auth.model";
import { DeviceSessionModel, ProfileModel } from "../models/core";
import { NovusStarTimesModel } from "../models/stats/novus-star-times";
import { Tf2ActiveLoadoutModel } from "../models/tf2-active-loadouts";
import { testDatabaseUrl } from "../testing";
import { dropChangedIndexes, updateChangedTtls } from "./indexes";

const DATABASE_URL = testDatabaseUrl(
	"db_indexes",
	process.env.DB_TEST_DATABASE_URL
);

const dropTestDb = async () => {
	const { name } = mongoose.connection;
	if (!name.startsWith("hype_test")) {
		throw new Error(`Refusing to drop non-test database ${name}`);
	}
	await mongoose.connection.dropDatabase();
};

const DOCS = 300;

/** Every stage name in the winning plan (e.g. "FETCH,IXSCAN"). */
async function planStages(
	model: { collection: mongoose.Collection },
	filter: Record<string, unknown>,
	options: { collation?: { locale: string; strength?: number } } = {}
): Promise<string> {
	const explained = (await model.collection
		.find(filter, options)
		.explain("queryPlanner")) as { queryPlanner: { winningPlan: unknown } };
	const plan = JSON.stringify(explained.queryPlanner.winningPlan);
	return [...plan.matchAll(/"stage":"([A-Z_]+)"/g)]
		.map((match) => match[1])
		.join(",");
}

beforeAll(async () => {
	// Only the models under test get indexes (built and awaited below).
	await createDb({ DATABASE_URL }, { autoCreate: false, autoIndex: false });
	await dropTestDb();
	await Promise.all(
		[UserModel, ProfileModel, DeviceSessionModel].map((model) =>
			model.createIndexes()
		)
	);
	const now = new Date();
	await UserModel.collection.insertMany(
		Array.from({ length: DOCS }, (_, i) => ({
			createdAt: now,
			email: `${i}@steam.invalid`,
			emailVerified: false,
			name: `u${i}`,
			steamId: String(76_561_198_000_000_000n + BigInt(i)),
			updatedAt: now,
		}))
	);
	await ProfileModel.collection.insertMany(
		Array.from({ length: DOCS }, (_, i) => ({
			legacyId: i,
			steamId: String(76_561_198_000_000_000n + BigInt(i)),
			userId: new mongoose.Types.ObjectId(),
			username: `Player${i}`,
		}))
	);
	await DeviceSessionModel.collection.insertMany(
		Array.from({ length: DOCS }, () => ({
			sessionId: new mongoose.Types.ObjectId(),
		}))
	);
}, 120_000);

afterAll(async () => {
	await dropTestDb();
	await mongoose.disconnect();
});

describe("partial unique indexes serve equality lookups", () => {
	test("user.steamId", async () => {
		const plan = await planStages(UserModel, {
			steamId: "76561198000000010",
		});
		expect(plan).toContain("IXSCAN");
		expect(plan).not.toContain("COLLSCAN");
	});

	test("legacyId equality and $in (legacyPlugin)", async () => {
		for (const filter of [
			{ legacyId: 10 },
			{ legacyId: "abc" },
			{ legacyId: { $in: [1, 2] } },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of explains
			const plan = await planStages(ProfileModel, filter);
			expect(plan).toContain("IXSCAN");
			expect(plan).not.toContain("COLLSCAN");
		}
	});

	test("device_sessions.sessionId", async () => {
		const plan = await planStages(DeviceSessionModel, {
			sessionId: new mongoose.Types.ObjectId(),
		});
		expect(plan).toContain("IXSCAN");
	});

	test("profiles.username with the index collation", async () => {
		const plan = await planStages(
			ProfileModel,
			{ username: "player10" },
			{ collation: { locale: "en", strength: 2 } }
		);
		expect(plan).toContain("IXSCAN");
	});
});

describe("Titan Plus subscribers", () => {
	test("every status range pages over the partial plusUntil index", async () => {
		const now = Date.now();
		await ProfileModel.collection.insertMany(
			[-40, -5, 3, 20, 400].map((days, i) => ({
				legacyId: 10_000 + i,
				plusUntil: new Date(now + days * 86_400_000),
				steamId: String(76_561_198_100_000_000n + BigInt(i)),
				userId: new mongoose.Types.ObjectId(),
				username: `Plus${i}`,
			}))
		);
		const at = new Date(now);
		const ranges = [
			{ $gt: at },
			{ $gte: new Date(now - 30 * 86_400_000), $lte: at },
		];
		const plans = await Promise.all(
			ranges.map(async (plusUntil) => {
				const explained = (await ProfileModel.collection
					.find({ plusUntil, userId: { $nin: [] } })
					.sort({ plusUntil: 1, _id: 1 })
					.limit(25)
					.explain("queryPlanner")) as {
					queryPlanner: { winningPlan: unknown };
				};
				return JSON.stringify(explained.queryPlanner.winningPlan);
			})
		);
		for (const plan of plans) {
			expect(plan).toContain("plusUntil_1__id_1");
			expect(plan).not.toContain("COLLSCAN");
		}
	});
});

describe("Loadout avatar pictures", () => {
	test("a removed upload finds its wearer through the partial indexes", async () => {
		const upload = "0123456789abcdef0123456789abcdef";
		const explained = (await ProfileModel.collection
			.find({
				$or: [
					{ "avatarChoice.kind": "loadout", "avatarChoice.upload": upload },
					{
						"avatarChoice.kind": "loadout",
						"avatarChoice.motion.upload": upload,
					},
				],
			})
			.explain("queryPlanner")) as {
			queryPlanner: { winningPlan: unknown };
		};
		const plan = JSON.stringify(explained.queryPlanner.winningPlan);
		expect(plan).toContain("avatarChoice.upload_1");
		expect(plan).toContain("avatarChoice.motion.upload_1");
		expect(plan).not.toContain("COLLSCAN");
	});
});

describe("dropChangedIndexes", () => {
	test("rebuilds an index whose partial filter changed", async () => {
		const collection = mongoose.connection.collection("idx_changed");
		await collection.createIndex(
			{ legacyId: 1 },
			{
				name: "legacyId_1",
				partialFilterExpression: { legacyId: { $type: ["number", "string"] } },
				unique: true,
			}
		);
		const schema = new mongoose.Schema({
			legacyId: mongoose.Schema.Types.Mixed,
		});
		schema.index(
			{ legacyId: 1 },
			{ partialFilterExpression: { legacyId: { $exists: true } }, unique: true }
		);
		const model = mongoose.model("IdxChanged", schema, "idx_changed");
		expect(await dropChangedIndexes(model)).toEqual(["legacyId_1"]);
		await model.createIndexes();
		const rebuilt = (await collection.indexes()).find(
			(index) => index.name === "legacyId_1"
		);
		expect(rebuilt?.partialFilterExpression).toEqual({
			legacyId: { $exists: true },
		});
		expect(await dropChangedIndexes(model)).toEqual([]);
		mongoose.deleteModel("IdxChanged");
	});
});

describe("updateChangedTtls", () => {
	test("applies a changed TTL in place, so createIndexes no longer conflicts", async () => {
		const collection = mongoose.connection.collection("idx_ttl");
		await collection.createIndex(
			{ time: 1 },
			{ expireAfterSeconds: 7 * 86_400, name: "time_1" }
		);
		const schema = new mongoose.Schema({ time: Date });
		schema.index({ time: 1 }, { expireAfterSeconds: 3600 });
		const model = mongoose.model("IdxTtl", schema, "idx_ttl");
		expect(await updateChangedTtls(model)).toEqual(["time_1"]);
		await model.createIndexes();
		const updated = (await collection.indexes()).find(
			(index) => index.name === "time_1"
		);
		expect(updated?.expireAfterSeconds).toBe(3600);
		expect(await updateChangedTtls(model)).toEqual([]);
		mongoose.deleteModel("IdxTtl");
	});
});

describe("NovusStarTimes", () => {
	const OLD = "map_1_popfile_1_teamSize_1_x1000_1";
	const row = {
		map: "mvm_coaltown",
		popfile: "mvm_coaltown_advanced",
		teamSize: 2,
		x1000: false,
	};
	const sync = () =>
		(
			NovusStarTimesModel as unknown as {
				beforeSyncIndexes: () => Promise<void>;
			}
		).beforeSyncIndexes();
	const names = async () =>
		(await NovusStarTimesModel.collection.indexes()).map((index) => index.name);

	test("the old unique index makes room for the extended upgrades", async () => {
		const { collection } = NovusStarTimesModel;
		await collection.createIndex(
			{ map: 1, popfile: 1, teamSize: 1, x1000: 1 },
			{ unique: true }
		);
		await collection.insertOne({ ...row });
		await expect(
			collection.insertOne({ ...row, extendedUpgrades: true })
		).rejects.toMatchObject({ code: 11_000 });

		await sync();
		expect(await names()).toEqual(["_id_", `${OLD}_extendedUpgrades_1`]);
		await sync();
		await NovusStarTimesModel.createIndexes();
		expect(await names()).toHaveLength(2);

		await collection.insertOne({ ...row, extendedUpgrades: true });
		await expect(collection.insertOne({ ...row })).rejects.toMatchObject({
			code: 11_000,
		});
		// The row from before has no field: a missing one and null are the same.
		await NovusStarTimesModel.updateOne(
			{ ...row, extendedUpgrades: null },
			{ $set: { clears: 7 } },
			{ upsert: true }
		);
		expect(await collection.countDocuments({})).toBe(2);
		expect(
			await collection.countDocuments({ clears: 7, extendedUpgrades: null })
		).toBe(1);
	});
});

describe("Tf2ActiveLoadout", () => {
	const OLD = "userId_1_class_1";
	const sync = () =>
		(
			Tf2ActiveLoadoutModel as unknown as {
				beforeSyncIndexes: () => Promise<void>;
			}
		).beforeSyncIndexes();

	test("a loadout from before the presets is worn in all eight", async () => {
		const { collection } = Tf2ActiveLoadoutModel;
		const id = () => new mongoose.Types.ObjectId();
		const [userId, everywhere, onlyB] = [id(), id(), id()];
		await collection.createIndex({ userId: 1, class: 1 }, { unique: true });
		await collection.insertOne({
			class: "scout",
			creationId: everywhere,
			userId,
		});

		await sync();
		const names = (await collection.indexes()).map((index) => index.name);
		expect(names).toEqual(["_id_", `${OLD}_preset_1`]);
		const worn = () =>
			Tf2ActiveLoadoutModel.find({ userId }).sort({ preset: 1 }).lean();
		expect((await worn()).map((row) => row.preset)).toEqual([
			0, 1, 2, 3, 4, 5, 6, 7,
		]);

		// Again changes nothing, and a preset's own pick stays.
		await collection.deleteMany({ preset: { $ne: 1 } });
		await collection.updateOne({ preset: 1 }, { $set: { creationId: onlyB } });
		await collection.insertOne({
			class: "scout",
			creationId: everywhere,
			userId,
		});
		await sync();
		await sync();
		const rows = await worn();
		expect(rows).toHaveLength(8);
		expect(String(rows[1]?.creationId)).toBe(String(onlyB));
		expect(String(rows[2]?.creationId)).toBe(String(everywhere));
	});
});
