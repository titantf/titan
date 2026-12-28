// Hold the Beat over HTTP (#210): hidden while its flag is off, a repeated
// request takes and pays the coins once, and the browser cannot say its own
// score, time or notes.
import { beforeEach, describe, expect, test } from "bun:test";

import type { RhythmFinished, RhythmView } from "@hype/contracts/rhythm";
import {
	RHYTHM_MAX_PRESSES,
	RHYTHM_PAYING_ROUNDS,
	RHYTHM_ROUND_MS,
} from "@hype/contracts/rhythm-rules";
import { mongoose, RhythmRoundModel } from "@hype/db";

import { buildTestClient, errorCode } from "../services/casino/test-app";
import {
	clearCollections,
	makeUser,
	profileOf,
	setupTestDb,
	type TestUser,
	testDbUrl,
} from "../services/casino/test-helpers";

process.env.DATABASE_URL = testDbUrl("routes_rhythm");
process.env.JOBS_ENABLED = "false";
const { casinoRhythmRoutes } = await import("./casino-rhythm");
const { setFlag } = await import("../services/core/flags");
const { get, post } = await buildTestClient("/api/casino/rhythm", (app) => {
	app.route("/api/casino/rhythm", casinoRhythmRoutes);
});

const setRhythm = (on: boolean) =>
	setFlag("rhythm", on, new mongoose.Types.ObjectId());

setupTestDb("routes_rhythm");
beforeEach(async () => {
	await clearCollections();
	await setRhythm(true);
});

const coinsOf = async (user: TestUser) =>
	(await profileOf(user.id))?.luckycoins;

async function start(user: TestUser, coins = 20) {
	const view = (await (
		await post("/rounds", user.id, { coins })
	).json()) as RhythmView;
	if (!view.open) {
		throw new Error("no round was opened");
	}
	return view.open;
}

/** Move the start of a round back, so its last note is over. */
const runOut = (id: string) =>
	RhythmRoundModel.updateOne(
		{ _id: id },
		{ $set: { createdAt: new Date(Date.now() - RHYTHM_ROUND_MS - 500) } }
	);

describe("the flag", () => {
	test("while it is off there is no page and no new round", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await setRhythm(false);
		for (const path of ["", "/history", "/practice", "/review"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential reads
			expect((await get(path, user.id)).status).toBe(404);
		}
		expect((await post("/rounds", user.id, { coins: 20 })).status).toBe(404);
		expect(await coinsOf(user)).toBe(100);
	});

	test("a round that runs when it goes off can be finished", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { id } = await start(user);
		await runOut(id);
		await setRhythm(false);
		const res = await post(`/rounds/${id}/presses`, user.id, { presses: [] });
		expect(res.status).toBe(200);
	});
});

describe("a round", () => {
	test("the same requests twice take and pay the coins once", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const key = crypto.randomUUID();
		await Promise.all(
			[1, 2, 3].map(() => post("/rounds", user.id, { coins: 20 }, key))
		);
		expect(await coinsOf(user)).toBe(80);
		const { open } = (await (await get("", user.id)).json()) as RhythmView;
		const id = String(open?.id);
		await runOut(id);
		const presses = (open?.notes ?? []).map(({ at, lane }, i) => ({
			at: at + ((i * 7) % 41) - 20,
			lane,
		}));
		const end = crypto.randomUUID();
		const send = () => post(`/rounds/${id}/presses`, user.id, { presses }, end);
		await Promise.all([send(), send()]);
		const again = (await (await send()).json()) as RhythmFinished;
		expect(again).toMatchObject({
			paying: 9,
			round: { payout: 30, score: 1000 },
		});
		expect(await coinsOf(user)).toBe(110);
	});

	test("before the last note is over the result is refused", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { id } = await start(user);
		const res = await post(`/rounds/${id}/presses`, user.id, { presses: [] });
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("TOO_EARLY");
	});

	test("the browser cannot send a score, a time or a payout", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { id } = await start(user);
		await runOut(id);
		const send = async (body: unknown) =>
			(await post(`/rounds/${id}/presses`, user.id, body)).status;
		expect(await send({ presses: [], score: 1000 })).toBe(400);
		expect(await send({ endedAt: "now", presses: [] })).toBe(400);
		expect(
			await send({ presses: [{ at: 5000, grade: "perfect", lane: 1 }] })
		).toBe(400);
		expect(await send({ presses: [{ at: 5000, lane: 4 }] })).toBe(400);
		expect(await send({ presses: [{ at: -1, lane: 0 }] })).toBe(400);
		const flood = Array.from({ length: RHYTHM_MAX_PRESSES + 1 }, () => ({
			at: 1,
			lane: 0,
		}));
		expect(await send({ presses: flood })).toBe(400);
		expect(await coinsOf(user)).toBe(80);
	});

	test("only Lucky Coins from 1 to 50", async () => {
		const user = await makeUser({ luckycoins: 100 });
		for (const body of [
			{ coins: 0 },
			{ coins: 51 },
			{ coins: 2.5 },
			{ coins: 5, currency: "credits" },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			expect((await post("/rounds", user.id, body)).status).toBe(400);
		}
		expect(await coinsOf(user)).toBe(100);
	});
});

describe("practice and who sees what", () => {
	test("a visitor sees the payouts of a player with every paying round left", async () => {
		const res = await get("");
		expect(res.status).toBe(200);
		expect((await res.json()) as RhythmView).toEqual({
			open: null,
			paying: RHYTHM_PAYING_ROUNDS,
		});
	});

	test("practice is free and leaves nothing behind", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const res = await get("/practice", user.id);
		expect(res.status).toBe(200);
		expect(await coinsOf(user)).toBe(100);
		expect(await RhythmRoundModel.countDocuments()).toBe(0);
	});

	test("own rounds need a sign-in, the review list needs staff", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { id } = await start(user);
		expect((await get("/history")).status).toBe(401);
		expect((await get(`/rounds/${id}`)).status).toBe(401);
		expect((await get("/review", user.id)).status).toBe(403);
		expect((await get(`/review/${id}`, user.id)).status).toBe(403);
	});

	test("another player's round is not there", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const other = await makeUser();
		const { id } = await start(user);
		await runOut(id);
		await post(`/rounds/${id}/presses`, user.id, { presses: [] });
		expect((await get(`/rounds/${id}`, user.id)).status).toBe(200);
		expect((await get(`/rounds/${id}`, other.id)).status).toBe(404);
	});
});
