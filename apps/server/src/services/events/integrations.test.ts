// Cross-package lookups shown on event pages, against the real models.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	ChallengeCategoryModel,
	ChallengeSetModel,
	GameServerModel,
	mongoose,
	PatchModel,
	ServerLiveModel,
} from "@hype/db";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import { seedLive } from "../servers/live-state/testing";
import { integrations } from "./integrations";

const DB_URL = SERVER_TEST_DB_URL;

beforeAll(async () => {
	// No automatic index builds: they run in the background for every model
	// and would recreate this database after afterAll's drop.
	await mongoose.connect(DB_URL, { autoIndex: false });
	for (const m of [
		ChallengeCategoryModel,
		ChallengeSetModel,
		GameServerModel,
		PatchModel,
		ServerLiveModel,
	]) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential setup keeps DDL simple
		await m.createCollection().catch(() => undefined);
		await m.collection.deleteMany({});
	}
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("serverStatus", () => {
	test("unknown address → null", async () => {
		expect(await integrations().serverStatus("10.0.0.1:27015")).toBeNull();
	});

	test("fresh live state → online with the latest numbers", async () => {
		const server = await GameServerModel.create({ address: "1.2.3.4:27015" });
		const now = Date.now();
		await seedLive(
			server._id,
			{ map: "cp_old", players: 1, slots: 24 },
			new Date(now - 60_000)
		);
		await seedLive(
			server._id,
			{ connecting: 2, map: "ctf_2fort", players: 12, slots: 32 },
			new Date(now - 5000)
		);
		expect(await integrations().serverStatus("1.2.3.4:27015")).toEqual({
			connecting: 2,
			map: "ctf_2fort",
			online: true,
			players: 12,
			slots: 32,
		});
	});

	test("stale plugin data (> 180 s, no A2S poller) → offline", async () => {
		const server = await GameServerModel.create({ address: "5.6.7.8:27015" });
		await seedLive(
			server._id,
			{ map: "pl_badwater", players: 20, slots: 24 },
			new Date(Date.now() - 181_000)
		);
		expect(await integrations().serverStatus("5.6.7.8:27015")).toMatchObject({
			online: false,
			players: 0,
		});
	});
});

describe("challenge sets and patches", () => {
	test("challenge sets resolve their category name", async () => {
		const category = await ChallengeCategoryModel.create({ name: "Weekly" });
		const set = await ChallengeSetModel.create({
			categoryId: category._id,
			code: "SUMMER",
			description: "Do things",
			name: "Summer set",
		});
		const options = await integrations().challengeSets();
		expect(options.find((o) => o.id === String(set._id))).toEqual({
			category: "Weekly",
			code: "SUMMER",
			description: "Do things",
			id: String(set._id),
			name: "Summer set",
		});
		expect(await integrations().challengeSet(String(set._id))).toEqual({
			code: "SUMMER",
			id: String(set._id),
			name: "Summer set",
		});
	});

	test("hidden patches only for admins", async () => {
		const patch = await PatchModel.create({ number: "9.9", visible: false });
		expect(await integrations().patch(String(patch._id), false)).toBeNull();
		expect(await integrations().patch(String(patch._id), true)).toMatchObject({
			number: "9.9",
		});
	});
});
