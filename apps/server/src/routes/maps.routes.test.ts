// HTTP-level checks of GET /api/maps: a public read (no sign-in, shared
// caches, a per-address rate limit) whose cards carry measured numbers only:
// the rating totals of the map's record, play from the servers' player
// samples and joins of the last 30 days, and nothing made up for maps
// nobody rated or played.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import type { MapList } from "@hype/contracts/maps";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const {
	MapEntryModel,
	mongoose,
	NewMapModel,
	ServerConnectModel,
	ServerStatModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { clearCache } = await import("../services/stats/cache");
const { MAP_LIST_CACHE } = await import("../services/maps/list");
const { memoryRateLimits } = await import("../lib/http");
const { PUBLIC_READ_LIMIT } = await import("../lib/rate-limit");

const app = createApp();
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
let ipSeq = 0;

/** A fresh address per request (the limiter counts per address). */
function nextIp(): string {
	ipSeq += 1;
	return `198.51.100.${ipSeq % 250}`;
}

/** A signed-out request. */
async function get(path: string, ip = nextIp()) {
	const res = await app.request(path, { headers: { "x-real-ip": ip } });
	return { body: (await res.json()) as MapList, res };
}

const names = (list: MapList) => list.items.map((m) => m.name);

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

beforeEach(() => {
	clearCache(MAP_LIST_CACHE);
	memoryRateLimits.clear();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("GET /api/maps on an empty database", () => {
	test("answers 200 with an empty list, signed out, publicly cacheable", async () => {
		const { body, res } = await get("/api/maps");
		expect(res.status).toBe(200);
		expect(body).toEqual({ items: [], modes: [], nextCursor: null, total: 0 });
		expect(res.headers.get("cache-control")).toStartWith("public, max-age=30");
	});
});

describe("GET /api/maps with maps", () => {
	beforeAll(async () => {
		const now = Date.now();
		await NewMapModel.insertMany([
			{
				addedAt: new Date("2026-01-01T00:00:00Z"),
				map: "cp_badlands",
				thumbnailUrl: "https://media.example/badlands.jpg",
			},
			// An older row of the same map: one card, the newest row wins.
			{ addedAt: new Date("2025-01-01T00:00:00Z"), map: "CP_Badlands" },
			{ addedAt: new Date("2026-11-20T00:00:00Z"), map: "koth_lakeside_final" },
			{ addedAt: new Date("2026-06-01T00:00:00Z"), map: "pl_upward" },
		]);
		await MapEntryModel.insertMany([
			{
				creators: [{ name: "Valve" }],
				name: "cp_badlands",
				rating: { count: 2, distribution: [0, 0, 0, 1, 1], sum: 9 },
			},
			{ name: "pl_upward", titleOverride: "Upward Bound" },
		]);
		await ServerStatModel.insertMany([
			{
				bots: 2,
				date: new Date(now - HOUR_MS),
				ip: "10.0.0.1:27015",
				map: "koth_lakeside_final",
				players: 10,
			},
			{
				bots: 0,
				date: new Date(now - 2 * HOUR_MS),
				ip: "10.0.0.2:27015",
				map: "koth_lakeside_final",
				players: 5,
			},
			// Bots only: no human player-seconds.
			{
				bots: 6,
				date: new Date(now - 3 * HOUR_MS),
				ip: "10.0.0.3:27015",
				map: "pl_upward",
				players: 6,
			},
			// Outside the 30-day window.
			{
				bots: 0,
				date: new Date(now - 40 * DAY_MS),
				ip: "10.0.0.1:27015",
				map: "koth_lakeside_final",
				players: 24,
			},
			// The network-wide row is no map.
			{
				bots: 0,
				date: new Date(now - HOUR_MS),
				ip: "all",
				map: "-",
				players: 15,
			},
		]);
		await ServerConnectModel.insertMany([
			{
				createdAt: new Date(now - HOUR_MS),
				map: "koth_lakeside_final",
				steamId: "76561198000000001",
			},
			{
				createdAt: new Date(now - 2 * HOUR_MS),
				map: "koth_lakeside_final",
				steamId: "76561198000000001",
			},
			{
				createdAt: new Date(now - 3 * HOUR_MS),
				map: "koth_lakeside_final",
				steamId: "76561198000000002",
			},
			{
				createdAt: new Date(now - 40 * DAY_MS),
				map: "koth_lakeside_final",
				steamId: "76561198000000003",
			},
		]);
	});

	test("cards carry the record's rating and the measured play of 30 days", async () => {
		const { body, res } = await get("/api/maps?sort=name");
		expect(res.status).toBe(200);
		expect(body.total).toBe(3);
		expect(names(body)).toEqual([
			"cp_badlands",
			"koth_lakeside_final",
			"pl_upward",
		]);
		const [badlands, lakeside, upward] = body.items;
		expect(badlands?.rating).toEqual({
			average: 4.5,
			count: 2,
			distribution: [0, 0, 0, 1, 1],
		});
		expect(badlands?.creators).toEqual([
			{ name: "Valve", profileUrl: null, steamId: null },
		]);
		expect(badlands?.cover?.url).toBe("https://media.example/badlands.jpg");
		expect(badlands?.addedAt).toBe("2026-01-01T00:00:00.000Z");
		expect(badlands?.last30).toEqual({
			peakPlayers: 0,
			secondsPlayed: 0,
			uniquePlayers: 0,
		});
		// (10 - 2) + 5 humans, one 5-minute sample each.
		expect(lakeside?.last30).toEqual({
			peakPlayers: 8,
			secondsPlayed: 13 * 300,
			uniquePlayers: 2,
		});
		expect(lakeside?.title).toBe("Lakeside");
		expect(lakeside?.mode).toBe("koth");
		expect(lakeside?.rating.count).toBe(0);
		expect(lakeside?.cover).toBeNull();
		expect(upward?.title).toBe("Upward Bound");
		expect(upward?.last30.secondsPlayed).toBe(0);
		// No live server runs any of them.
		expect(
			body.items.every((m) => m.playersNow === 0 && m.serversNow === 0)
		).toBe(true);
	});

	test("search narrows the list and the mode counts", async () => {
		const { body } = await get("/api/maps?q=lake");
		expect(names(body)).toEqual(["koth_lakeside_final"]);
		expect(body.total).toBe(1);
		expect(body.modes).toEqual([{ count: 1, mode: "koth" }]);
		const title = await get("/api/maps?q=upward%20bound");
		expect(names(title.body)).toEqual(["pl_upward"]);
		const creator = await get("/api/maps?q=valve");
		expect(names(creator.body)).toEqual(["cp_badlands"]);
	});

	test("a mode filters the list; the chips keep every mode's count", async () => {
		const { body } = await get("/api/maps?mode=cp");
		expect(names(body)).toEqual(["cp_badlands"]);
		expect(body.total).toBe(1);
		expect(body.modes).toHaveLength(3);
		expect((await get("/api/maps?mode=nope")).res.status).toBe(400);
	});

	test("sorts by play, rating, date and name", async () => {
		expect(names((await get("/api/maps")).body)[0]).toBe("koth_lakeside_final");
		expect(names((await get("/api/maps?sort=rating")).body)[0]).toBe(
			"cp_badlands"
		);
		expect(names((await get("/api/maps?sort=newest")).body)).toEqual([
			"koth_lakeside_final",
			"pl_upward",
			"cp_badlands",
		]);
	});

	test("cursor pages walk the whole list once; a bad cursor is 400", async () => {
		const seen: string[] = [];
		let cursor: string | null = null;
		for (let page = 0; page < 5; page += 1) {
			const query: string = cursor ? `&cursor=${cursor}` : "";
			// biome-ignore lint/performance/noAwaitInLoops: each page needs the previous cursor
			const { body } = await get(`/api/maps?sort=name&limit=2${query}`);
			expect(body.total).toBe(3);
			seen.push(...names(body));
			cursor = body.nextCursor;
			if (!cursor) {
				break;
			}
		}
		expect(seen).toEqual(["cp_badlands", "koth_lakeside_final", "pl_upward"]);
		const bad = await app.request("/api/maps?cursor=not-a-cursor");
		expect(bad.status).toBe(400);
		expect(((await bad.json()) as { error: { code: string } }).error.code).toBe(
			"INVALID_CURSOR"
		);
	});

	test("one address gets 429 after its reads of a minute; others do not", async () => {
		const ip = "203.0.113.240";
		const statuses = await Promise.all(
			Array.from(
				{ length: PUBLIC_READ_LIMIT },
				async () => (await get("/api/maps", ip)).res.status
			)
		);
		expect(statuses.every((s) => s === 200)).toBe(true);
		const over = await app.request("/api/maps", {
			headers: { "x-real-ip": ip },
		});
		expect(over.status).toBe(429);
		expect(over.headers.get("retry-after")).not.toBeNull();
		expect(
			((await over.json()) as { error: { code: string } }).error.code
		).toBe("RATE_LIMITED");
		expect((await get("/api/maps", "203.0.113.241")).res.status).toBe(200);
	}, 30_000);
});
