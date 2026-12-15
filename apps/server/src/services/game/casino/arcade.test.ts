// The in-game casino gate (arcade.ts): the private `arcade` section answers
// the `arcade` flag and the linked account's 18+ answer, only to an official
// server with the player in game; the answer's rev watch and the flag switch
// raise its rev so connected servers refetch.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	FeatureFlagModel,
	GamePlayerRevModel,
	mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";

import type { App } from "../../../app";
import { clearFlagsCache, setFlag } from "../../core/flags";
import { handleChange } from "../core/rev-changes";
import { revFromDate } from "../core/revs";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { arcadeSection, bumpArcadeInGame } from "./arcade";
import { join } from "./casino-test-helpers";

const A = "76561198000000101";
const B = "76561198000000102";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests(["FeatureFlag", "GamePresence", "GamePlayerRev"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await FeatureFlagModel.deleteMany({});
	clearFlagsCache();
});

const arcadeOf = (body: Record<string, unknown> | null) =>
	((body?.sections ?? {}) as Record<string, unknown>).arcade;

const arcadeRev = async (steamId: string) =>
	(
		await GamePlayerRevModel.findOne({ steamId }).lean<{
			revs?: Record<string, string>;
		}>()
	)?.revs?.arcade;

async function setAnswer(steamId: string, ageBracket: string | null) {
	const profile = await ProfileModel.findOne({ steamId }, { userId: 1 }).lean();
	await UserModel.updateOne({ _id: profile?.userId }, { $set: { ageBracket } });
}

describe("arcade section", () => {
	test("no answer, under 18 and 18+ on an official server with the player in game", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const read = async () =>
			arcadeOf((await sim.snapshot(A, { sections: ["arcade"] })).body);

		// A game-created account has no answer: refused.
		expect(await read()).toEqual({ adult: false, enabled: true });
		await setAnswer(A, "under18");
		expect(await read()).toEqual({ adult: false, enabled: true });
		await setAnswer(A, "18plus");
		expect(await read()).toEqual({ adult: true, enabled: true });
	});

	test("the flag is read past the cache", async () => {
		expect(await arcadeSection(null)).toEqual({ adult: false, enabled: true });
		// Written behind the cache's back (another instance's switch).
		await FeatureFlagModel.create({ enabled: false, key: "arcade" });
		expect(await arcadeSection(null)).toEqual({ adult: false, enabled: false });
	});

	test("community servers get the hidden body, never the answer", async () => {
		const community = await createSimServer(app, { trust: "community" });
		await join(community, [A]);
		await setAnswer(A, "18plus");
		const res = await community.snapshot(A);
		expect(arcadeOf(res.body)).toEqual({ adult: false, enabled: false });
	});

	test("another official server without the player gets NOT_PRESENT", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const other = await createSimServer(app);
		const res = await other.snapshot(A, { sections: ["arcade"] });
		expect(arcadeOf(res.body)).toEqual({ error: "NOT_PRESENT" });
	});
});

describe("arcade revs", () => {
	test("switching the flag bumps every player in game to the next second", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		const now = new Date("2027-01-01T00:00:00Z");
		expect(await bumpArcadeInGame(now)).toBe(2);
		const next = revFromDate(new Date(now.getTime() + 1000));
		expect(await arcadeRev(A)).toBe(next);
		expect(await arcadeRev(B)).toBe(next);
	});

	test("setFlag('arcade') fans out; other flags do not", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const admin = new mongoose.Types.ObjectId();
		await setFlag("challenges", true, admin);
		expect(await arcadeRev(A)).toBeUndefined();
		await setFlag("arcade", false, admin);
		expect(await arcadeRev(A)).toBeDefined();
	});

	test("a website age answer refetches the section", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		const change = (fields: Record<string, unknown>) =>
			handleChange({
				_id: {},
				clusterTime: { i: 1, t: 1_900_000_000 },
				documentKey: { _id: profile?.userId },
				fullDocument: { _id: profile?.userId, steamId: A },
				ns: { coll: "user" },
				operationType: "update",
				updateDescription: { updatedFields: fields },
			});
		await change({ name: "renamed" });
		expect(await arcadeRev(A)).toBeUndefined();
		await change({ ageBracket: "18plus" });
		expect(await arcadeRev(A)).toBe("1900000000000001");
	});
});
