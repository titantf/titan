// List search (`q`) of the chat lists: LFG parties and couples. Every word
// must appear (any order, part of a word counts) in a text field or the name
// or SteamID of a player on the row.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { LfgPartyModel, MarriageModel, mongoose } = await import("@hype/db");
const { routeHarness } = await import("../../testing/route-harness");
const { get, makeUser } = await routeHarness();

type Harness = Awaited<ReturnType<typeof routeHarness>>;
type Player = Awaited<ReturnType<Harness["makeUser"]>>;

interface PartyPage {
	items: { leader: { steamId: string }; title: string }[];
	nextCursor: string | null;
	total?: number;
}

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

async function party(leader: Player, title: string, extra = {}, ageMs = 0) {
	await LfgPartyModel.collection.insertOne({
		createdAt: new Date(Date.now() - ageMs),
		description: "",
		leaderId: new mongoose.Types.ObjectId(leader.id),
		players: 4,
		steamId: leader.steamId,
		tags: [],
		title,
		voice: false,
		...extra,
	});
}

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
	await party(
		medic,
		"Payload pushers",
		{ players: 6, tags: ["Payload"] },
		3 * HOUR
	);
	await party(
		scout,
		"MvM tonight",
		{ description: "bring a medic", tags: ["Mann Up"], voice: true },
		2 * HOUR
	);
	await party(heavy, "Trade chill", { players: 2, tags: ["Trading"] }, HOUR);
	// Too old for the board: a search never brings it back.
	await party(medic, "Old payload run", { tags: ["Payload"] }, 7 * HOUR);
	await marry(medic, heavy, 500, 2);
	await marry(scout, spy, 900, 30);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const titles = (page: PartyPage) => page.items.map((p) => p.title);

describe("GET /api/chat/lfg?q=", () => {
	test("matches title, tag, description and the leader's name", async () => {
		const tag = await get<PartyPage>("/api/chat/lfg?q=PAYLOAD");
		expect(titles(tag.body)).toEqual(["Payload pushers"]);
		expect(tag.body.total).toBe(1);
		// "medic" is in a description and in a leader's name.
		const both = await get<PartyPage>("/api/chat/lfg?q=medic");
		expect(titles(both.body)).toEqual(["MvM tonight", "Payload pushers"]);
		const leader = await get<PartyPage>("/api/chat/lfg?q=weapons%20trade");
		expect(titles(leader.body)).toEqual(["Trade chill"]);
		const bySteamId = await get<PartyPage>(`/api/chat/lfg?q=${scout.steamId}`);
		expect(titles(bySteamId.body)).toEqual(["MvM tonight"]);
	});

	test("no match is an empty page", async () => {
		const res = await get<PartyPage>("/api/chat/lfg?q=payload%20zebra");
		expect(res.status).toBe(200);
		expect(res.body).toEqual({ items: [], nextCursor: null, total: 0 });
	});

	test("stays inside the 6 hour window", async () => {
		const res = await get<PartyPage>("/api/chat/lfg?q=old%20payload");
		expect(res.body.items).toEqual([]);
	});

	test("pages with the cursor and keeps the search", async () => {
		const first = await get<PartyPage>("/api/chat/lfg?q=medic&limit=1");
		expect(titles(first.body)).toEqual(["MvM tonight"]);
		expect(first.body.total).toBe(2);
		const cursor = encodeURIComponent(first.body.nextCursor ?? "");
		const second = await get<PartyPage>(
			`/api/chat/lfg?q=medic&limit=1&cursor=${cursor}`
		);
		expect(titles(second.body)).toEqual(["Payload pushers"]);
		expect(second.body.nextCursor).toBeNull();
		expect(second.body.total).toBeUndefined();
	});

	test("regex characters are plain text", async () => {
		expect((await get<PartyPage>("/api/chat/lfg?q=.*")).body.items).toEqual([]);
		expect((await get<PartyPage>("/api/chat/lfg?q=(")).body.items).toEqual([]);
		const tooLong = await get(`/api/chat/lfg?q=${"a".repeat(501)}`);
		expect(tooLong.status).toBe(400);
	});

	test("without q the board is unchanged", async () => {
		const res = await get<PartyPage>("/api/chat/lfg");
		expect(titles(res.body)).toEqual([
			"Trade chill",
			"MvM tonight",
			"Payload pushers",
		]);
		expect(res.body.total).toBeUndefined();
	});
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

describe("GET /api/chat/lfg sort and filters", () => {
	test("each order, ties by id the same way", async () => {
		const oldest = await get<PartyPage>("/api/chat/lfg?sort=oldest");
		expect(titles(oldest.body)).toEqual([
			"Payload pushers",
			"MvM tonight",
			"Trade chill",
		]);
		const players = await get<PartyPage>("/api/chat/lfg?sort=players");
		expect(titles(players.body)).toEqual([
			"Payload pushers",
			"MvM tonight",
			"Trade chill",
		]);
	});

	test("an unknown order or filter falls back", async () => {
		const res = await get<PartyPage>("/api/chat/lfg?sort=best&mode=x&voice=y");
		expect(res.status).toBe(200);
		expect(titles(res.body)).toEqual([
			"Trade chill",
			"MvM tonight",
			"Payload pushers",
		]);
	});

	test("game mode and voice filters, alone and with q", async () => {
		const mvm = await get<PartyPage>("/api/chat/lfg?mode=mvm");
		expect(titles(mvm.body)).toEqual(["MvM tonight"]);
		const casual = await get<PartyPage>("/api/chat/lfg?mode=casual");
		expect(titles(casual.body)).toEqual(["Payload pushers"]);
		const voice = await get<PartyPage>("/api/chat/lfg?voice=required");
		expect(titles(voice.body)).toEqual(["MvM tonight"]);
		const quiet = await get<PartyPage>("/api/chat/lfg?voice=none");
		expect(titles(quiet.body)).toEqual(["Trade chill", "Payload pushers"]);
		const both = await get<PartyPage>("/api/chat/lfg?q=medic&mode=casual");
		expect(titles(both.body)).toEqual(["Payload pushers"]);
		expect(both.body.total).toBe(1);
	});

	test("the cursor follows the chosen order", async () => {
		const first = await get<PartyPage>("/api/chat/lfg?sort=players&limit=2");
		expect(titles(first.body)).toEqual(["Payload pushers", "MvM tonight"]);
		const cursor = encodeURIComponent(first.body.nextCursor ?? "");
		const second = await get<PartyPage>(
			`/api/chat/lfg?sort=players&limit=2&cursor=${cursor}`
		);
		expect(titles(second.body)).toEqual(["Trade chill"]);
		expect(second.body.nextCursor).toBeNull();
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
