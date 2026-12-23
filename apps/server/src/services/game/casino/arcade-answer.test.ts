// `casino.age.answer` (arcade.ts applyAgeAnswer, #1447): the answer to the
// in-game 18+ question is stored once, on the user of the Steam account that
// is playing, with the website's rules; under 18 is final.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { GamePlayerRevModel, ProfileModel, UserModel } from "@hype/db";
import type { AgeAnswerResult } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { join, ok, run } from "./casino-test-helpers";

const A = "76561198000000301";
const B = "76561198000000302";
const FINAL = { code: "AGE_ANSWER_FINAL", status: "rejected" };

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests(["GamePresence", "GamePlayerRev"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const give = (sim: SimServer, steamId: string, answer: string) =>
	run(sim, "casino.age.answer", steamId, { answer });

async function userOf(steamId: string) {
	const profile = await ProfileModel.findOne({ steamId }, { userId: 1 }).lean();
	return UserModel.findById(profile?.userId).lean();
}

async function setBracket(steamId: string, ageBracket: string) {
	const user = await userOf(steamId);
	await UserModel.updateOne({ _id: user?._id }, { $set: { ageBracket } });
}

async function sectionOf(sim: SimServer, steamId: string) {
	const res = await sim.snapshot(steamId, { sections: ["arcade"] });
	return (res.body?.sections as Record<string, unknown> | undefined)?.arcade;
}

describe("casino.age.answer", () => {
	test("18 or older is stored on the player's own account and opens the section", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		expect(ok<AgeAnswerResult>(await give(sim, A, "18plus"))).toEqual({
			adult: true,
		});
		const user = await userOf(A);
		expect(user?.ageBracket).toBe("18plus");
		expect(user?.adultConfirmedAt).toBeInstanceOf(Date);
		expect(user?.ageConfirmedAt).toBeInstanceOf(Date);
		expect(await sectionOf(sim, A)).toEqual({
			adult: true,
			answer: "18plus",
			enabled: true,
		});
		// The servers refetch the section, and nobody else was answered for.
		const rev = await GamePlayerRevModel.findOne({ steamId: A }).lean<{
			revs?: Record<string, string>;
		}>();
		expect(rev?.revs?.arcade).toBeDefined();
		expect((await userOf(B))?.ageBracket).toBeUndefined();
	});

	test("under 18 is final, in game too", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		expect(ok<AgeAnswerResult>(await give(sim, A, "under18"))).toEqual({
			adult: false,
		});
		const user = await userOf(A);
		// Not a 16+ confirmation: the website still asks that question.
		expect(user?.ageBracket).toBe("minor");
		expect(user?.ageConfirmedAt).toBeUndefined();
		expect(await sectionOf(sim, A)).toEqual({
			adult: false,
			answer: "under18",
			enabled: true,
		});
		expect(await give(sim, A, "18plus")).toMatchObject(FINAL);
		expect((await userOf(A))?.ageBracket).toBe("minor");
		// The same answer again changes nothing.
		ok(await give(sim, A, "under18"));
	});

	test("after the website's 16 or older, both answers move on from it", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await setBracket(A, "16plus");
		await setBracket(B, "16plus");
		ok(await give(sim, A, "under18"));
		ok(await give(sim, B, "18plus"));
		expect((await userOf(A))?.ageBracket).toBe("under18");
		expect((await userOf(B))?.ageBracket).toBe("18plus");
	});

	test("an answer given on the website stands", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await setBracket(A, "under18");
		await setBracket(B, "18plus");
		expect(await give(sim, A, "18plus")).toMatchObject(FINAL);
		expect(await give(sim, B, "under18")).toMatchObject(FINAL);
		expect((await userOf(A))?.ageBracket).toBe("under18");
		expect((await userOf(B))?.ageBracket).toBe("18plus");
	});

	test("a community server cannot answer for a player", async () => {
		const community = await createSimServer(app, { trust: "community" });
		await join(community, [A]);
		const res = await give(community, A, "18plus");
		expect(res).toMatchObject({ code: "FORBIDDEN_TYPE", status: "rejected" });
		expect((await userOf(A))?.ageBracket).toBeUndefined();
	});

	test("the 16+ and unknown answers are not accepted from the game", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		expect(await give(sim, A, "16plus")).toMatchObject({
			code: "INVALID_PAYLOAD",
			status: "rejected",
		});
	});
});
