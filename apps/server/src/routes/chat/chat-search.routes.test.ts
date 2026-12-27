// List search (`q`) of the couples board. Every word must appear (any order,
// part of a word counts) in the name or SteamID of a player on the row.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { MarriageModel, mongoose } = await import("@hype/db");
const { routeHarness } = await import("../../testing/route-harness");
const { get, makeUser } = await routeHarness();

type Harness = Awaited<ReturnType<typeof routeHarness>>;
type Player = Awaited<ReturnType<Harness["makeUser"]>>;

interface CouplePage {
	items: { rank: number; score: number }[];
	pages: number;
	total: number;
}

let medic: Player;
let scout: Player;
let heavy: Player;
let spy: Player;

const HOUR = 3_600_000;

async function marry(a: Player, b: Player, score: number, daysAgo: number) {
	await MarriageModel.collection.insertOne({
		score,
		since: new Date(Date.now() - daysAgo * 24 * HOUR),
		sourceSteamId: a.steamId,
		targetSteamId: b.steamId,
	});
}

beforeAll(async () => {
	await resetTestDatabase();
	medic = await makeUser("Doctor Medic");
	scout = await makeUser("Speedy Scout");
	heavy = await makeUser("Heavy Weapons");
	spy = await makeUser("Sneaky (Spy)");
	await marry(medic, heavy, 500, 2);
	await marry(scout, spy, 900, 30);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("GET /api/chat/couples?q=", () => {
	test("finds a couple by either partner's name, rank kept", async () => {
		const res = await get<CouplePage>("/api/chat/couples?q=heavy");
		expect(res.body.items.map((c) => [c.rank, c.score])).toEqual([[2, 500]]);
		expect(res.body.total).toBe(1);
		const target = await get<CouplePage>("/api/chat/couples?q=sneaky");
		expect(target.body.items.map((c) => c.rank)).toEqual([1]);
		const words = await get<CouplePage>("/api/chat/couples?q=speedy%20spy");
		expect(words.body.items.map((c) => c.score)).toEqual([900]);
	});

	test("finds a couple by SteamID", async () => {
		const res = await get<CouplePage>(`/api/chat/couples?q=${medic.steamId}`);
		expect(res.body.items.map((c) => c.score)).toEqual([500]);
	});

	test("no match", async () => {
		const res = await get<CouplePage>("/api/chat/couples?q=pyro");
		expect(res.body).toMatchObject({ items: [], pages: 1, total: 0 });
	});

	test("pages a search", async () => {
		const first = await get<CouplePage>("/api/chat/couples?q=e&limit=1&page=1");
		expect(first.body.items.map((c) => c.rank)).toEqual([1]);
		expect(first.body).toMatchObject({ pages: 2, total: 2 });
		const second = await get<CouplePage>(
			"/api/chat/couples?q=e&limit=1&page=2"
		);
		expect(second.body.items.map((c) => c.rank)).toEqual([2]);
	});

	test("regex characters are plain text", async () => {
		const paren = await get<CouplePage>("/api/chat/couples?q=(spy)");
		expect(paren.body.items.map((c) => c.score)).toEqual([900]);
		const any = await get<CouplePage>("/api/chat/couples?q=.*");
		expect(any.body.items).toEqual([]);
	});
});

describe("GET /api/chat/couples sort", () => {
	const scores = (page: CouplePage) => page.items.map((c) => c.score);
	const ranks = (page: CouplePage) => page.items.map((c) => c.rank);

	test("newest and longest together, ranks stay the board place", async () => {
		const newest = await get<CouplePage>("/api/chat/couples?sort=newest");
		expect(scores(newest.body)).toEqual([500, 900]);
		expect(ranks(newest.body)).toEqual([2, 1]);
		const oldest = await get<CouplePage>("/api/chat/couples?sort=oldest");
		expect(scores(oldest.body)).toEqual([900, 500]);
		expect(ranks(oldest.body)).toEqual([1, 2]);
	});

	test("an unknown order falls back to the board", async () => {
		const res = await get<CouplePage>("/api/chat/couples?sort=random");
		expect(res.status).toBe(200);
		expect(ranks(res.body)).toEqual([1, 2]);
	});

	test("order with a search, and pages keep the order", async () => {
		const res = await get<CouplePage>("/api/chat/couples?q=e&sort=newest");
		expect(scores(res.body)).toEqual([500, 900]);
		const second = await get<CouplePage>(
			"/api/chat/couples?sort=newest&limit=1&page=2"
		);
		expect(scores(second.body)).toEqual([900]);
		expect(ranks(second.body)).toEqual([1]);
	});
});
