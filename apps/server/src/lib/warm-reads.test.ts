import { afterAll, beforeAll, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, ProfileModel } = await import("@hype/db");
const { routeHarness } = await import("../testing/route-harness");
const { profileReads, SHARED_READS, warmReads } = await import("./warm-reads");
const { app, makeUser } = await routeHarness();

const PAGE = profileReads("").length;
/** The player who was on the website last. */
let steamId = "";

/** An app that writes down what it was asked. */
const recorder = (answer: () => Promise<Response>) => {
	const asked: string[] = [];
	return {
		asked,
		request: (path: string) => {
			asked.push(path);
			return answer();
		},
	};
};

beforeAll(async () => {
	await resetTestDatabase();
	({ steamId } = await makeUser());
	await ProfileModel.updateOne(
		{ steamId },
		{ $set: { lastSeenWebAt: new Date() } }
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

test("the API has every read", async () => {
	const wrong: string[] = [];
	for (const path of [...SHARED_READS, ...profileReads(steamId)]) {
		// biome-ignore lint/performance/noAwaitInLoops: one read at a time
		const res = await app.request(path);
		const body = await res.text();
		// The test player has no legends and no missions: the route may say so.
		const noData = res.status === 404 && !body.includes("No route for");
		if (!(res.ok || noData)) {
			wrong.push(`${res.status} ${path} ${body}`);
		}
	}
	expect(wrong).toEqual([]);
}, 60_000);

test("the last visitors' pages are read after the shared lists", async () => {
	const fake = recorder(() => Promise.resolve(new Response("{}")));
	expect(await warmReads(fake)).toBe(SHARED_READS.length + PAGE);
	expect(fake.asked).toEqual([...SHARED_READS, ...profileReads(steamId)]);
});

test("an answer that is an error does not stop the others", async () => {
	const fake = recorder(() =>
		Promise.resolve(new Response("no", { status: 503 }))
	);
	const players = () => Promise.resolve([steamId, steamId]);
	expect(await warmReads(fake, { players })).toBe(
		SHARED_READS.length + 2 * PAGE
	);
});

test("no further page once the time is up", async () => {
	const fake = recorder(() => Promise.resolve(new Response("{}")));
	const players = () => Promise.resolve([steamId]);
	expect(await warmReads(fake, { limitMs: 0, players })).toBe(
		SHARED_READS.length
	);
});
