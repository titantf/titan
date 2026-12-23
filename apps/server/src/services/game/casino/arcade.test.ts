// The in-game casino gate (arcade.ts): the private `arcade` section answers
// the linked account's 18+ answer (`enabled` always true), only to an
// official server with the player in game; the answer's rev watch raises its
// rev so connected servers refetch.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { GamePlayerRevModel, ProfileModel, UserModel } from "@hype/db";

import type { App } from "../../../app";
import { handleChange } from "../core/rev-changes";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { arcadeSection } from "./arcade";
import { join } from "./casino-test-helpers";

const A = "76561198000000101";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests(["GamePresence", "GamePlayerRev"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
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
		expect(await read()).toEqual({
			adult: false,
			answer: "none",
			enabled: true,
		});
		// 16 or older says nothing about 18: the game may still ask.
		await setAnswer(A, "16plus");
		expect(await read()).toEqual({
			adult: false,
			answer: "none",
			enabled: true,
		});
		await setAnswer(A, "under18");
		expect(await read()).toEqual({
			adult: false,
			answer: "under18",
			enabled: true,
		});
		await setAnswer(A, "18plus");
		expect(await read()).toEqual({
			adult: true,
			answer: "18plus",
			enabled: true,
		});
	});

	test("enabled is always true (no kill switch since #1377)", async () => {
		expect(await arcadeSection(null)).toEqual({
			adult: false,
			answer: "none",
			enabled: true,
		});
	});

	test("community servers get the hidden body, never the answer", async () => {
		const community = await createSimServer(app, { trust: "community" });
		await join(community, [A]);
		await setAnswer(A, "18plus");
		const res = await community.snapshot(A);
		expect(arcadeOf(res.body)).toEqual({
			adult: false,
			answer: "none",
			enabled: false,
		});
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
