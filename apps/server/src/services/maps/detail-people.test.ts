// The top players of a map's page, read from the test database: on a Slender
// map the days before #2828 count for play time only.
// Runs on the test database only; never on prod.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { MapPlayerDayModel, mongoose } = await import("@hype/db");
const { loadPeople } = await import("./detail-people");

const ANN = "76561198000000001";
const BOB = "76561198000000002";
const NOW = new Date("2026-12-28T12:00:00Z");

const played = (
	mapName: string,
	day: string,
	steamId: string,
	rounds: number,
	wins: number
) => ({
	day,
	// Now, not the day: the database drops rows with an old `dayAt`.
	dayAt: new Date(),
	kills: 0,
	mapName,
	rounds,
	seconds: 600,
	steamId,
	wins,
});

const top = async (map: string) =>
	(await loadPeople(map, NOW)).topPlayers.map((p) => ({
		rounds: p.rounds,
		secondsPlayed: p.secondsPlayed,
		steamId: p.steamId,
		wins: p.wins,
	}));

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await MapPlayerDayModel.insertMany([
		played("slender_test_b1", "2026-12-24", ANN, 55, 54),
		played("slender_test_b1", "2026-12-27", ANN, 4, 1),
		played("slender_test_b1", "2026-12-24", BOB, 4, 4),
		played("koth_test_b1", "2026-12-24", ANN, 5, 3),
		played("koth_test_b1", "2026-12-27", ANN, 4, 1),
	]);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("top players of a map", () => {
	test("a Slender map leaves out rounds the caught were said to win", async () => {
		expect(await top("slender_test_b1")).toEqual([
			{ rounds: 4, secondsPlayed: 1200, steamId: ANN, wins: 1 },
			// Old days only: the time stays, and no share of rounds won shows.
			{ rounds: 0, secondsPlayed: 600, steamId: BOB, wins: 0 },
		]);
	});

	test("any other map counts every day", async () => {
		expect(await top("koth_test_b1")).toEqual([
			{ rounds: 9, secondsPlayed: 1200, steamId: ANN, wins: 4 },
		]);
	});
});
