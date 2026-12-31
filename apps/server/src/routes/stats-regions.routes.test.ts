// HTTP-level checks of the regional leaderboards (/api/stats/leaderboards/*):
// ?region= and ?country= are validated against the known lists, a scoped board
// lists only its own players with ranks from 1, the standings add up, and
// GET /me is the signed-in player's own standing.
//   cd apps/server && bun test src/routes/stats-regions.routes.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac } from "node:crypto";
import type {
	CountryRow,
	DodgeballRow,
	OverallRow,
} from "@hype/contracts/stats";
import type {
	PlayerStanding,
	RegionStandings,
	ScopedLeaderboard,
} from "@hype/contracts/stats-regions";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { CoinflipModel, mongoose, ProfileModel, UserModel } = await import(
	"@hype/db"
);
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { clearCache } = await import("../services/stats/cache");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const BOARDS = "/api/stats/leaderboards";

interface Player {
	cookie: string;
	steamId: string;
}

let seq = 0;
async function makePlayer(
	name: string,
	country: string,
	score: number,
	fields: Record<string, unknown> = {}
): Promise<Player> {
	seq += 1;
	const steamId = String(76_561_198_500_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name,
			role: "user",
		},
		{ method: "admin" }
	);
	await UserModel.updateOne({ _id: user.id }, { $set: { steamId } });
	await ProfileModel.create({
		country,
		name,
		score,
		steamId,
		userId: user.id,
		...fields,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		steamId,
	};
}

const get = (path: string, player?: Player) =>
	app.request(path, {
		headers: {
			origin: ORIGIN,
			...(player ? { cookie: player.cookie } : {}),
		},
	});

async function board<Row>(path: string): Promise<ScopedLeaderboard<Row>> {
	const res = await get(`${BOARDS}${path}`);
	expect(res.status).toBe(200);
	expect(res.headers.get("cache-control")).toStartWith("public");
	return (await res.json()) as ScopedLeaderboard<Row>;
}

const names = (rows: { player: { name: string } }[]) =>
	rows.map((r) => r.player.name);

const players: Partial<Record<string, Player>> = {};

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await ProfileModel.createIndexes();
	players.de = await makePlayer("de", "DE", 1000);
	players.gb = await makePlayer("gb", "United Kingdom", 800, {
		stats: { srDodgeball: 50 },
	});
	players.my = await makePlayer("my", "MY", 700);
	players.none = await makePlayer("none", "", 5000);
	players.sg = await makePlayer("sg", "SG", 900, {
		stats: { srDodgeball: 10 },
	});
	players.sgLegacy = await makePlayer("sg-legacy", "Singapore", 500, {
		stats: { srDodgeball: 20 },
	});
	players.us = await makePlayer("us", "US", 600);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(() => {
	clearCache();
});

describe("scope parameters", () => {
	test("unknown or malformed values are 400 VALIDATION_ERROR, on every board", async () => {
		const paths = [
			"/overall?region=us",
			"/overall?region=SEA",
			"/overall?region=",
			"/overall?region=sea%27%3B--",
			"/overall?country=ZZ",
			"/overall?country=Singapore",
			"/overall?country=S",
			"/overall?country=",
			// At most one of the two.
			"/overall?region=sea&country=SG",
			"/overall?region=sea&limit=0",
			"/overall?country=SG&limit=101",
			"/activity?region=moon",
			"/casino?country=XX",
			"/dodgeball?region=asia&country=JP",
		];
		const answers = await Promise.all(
			paths.map(async (path) => {
				const res = await get(`${BOARDS}${path}`);
				const body = (await res.json()) as { error?: { code?: string } };
				return [path, res.status, body.error?.code];
			})
		);
		expect(answers).toEqual(
			paths.map((path) => [path, 400, "VALIDATION_ERROR"])
		);
	});

	test("country codes are accepted in any case; region ids are lower case", async () => {
		const lower = await board<OverallRow>("/overall?country=sg");
		expect(lower.scope).toMatchObject({
			country: { code: "SG", name: "Singapore" },
			kind: "country",
		});
		expect(names(lower.items)).toEqual(["sg", "sg-legacy"]);
	});
});

describe("player boards in a scope", () => {
	test("Global: everyone, a global scope, no globalRank", async () => {
		const body = await board<OverallRow>("/overall?limit=100");
		expect(names(body.items)).toEqual([
			"none",
			"de",
			"sg",
			"gb",
			"my",
			"us",
			"sg-legacy",
		]);
		expect(body.rows).toEqual(body.items);
		expect(body.scope.kind).toBe("global");
		expect(body.scope.players).toBeGreaterThanOrEqual(7);
		expect(body.items.every((r) => r.globalRank === undefined)).toBe(true);
	});

	test("a region: only its players, ranks from 1, global places, player count", async () => {
		const body = await board<OverallRow>("/overall?region=sea");
		expect(names(body.items)).toEqual(["sg", "my", "sg-legacy"]);
		expect(body.items.map((r) => r.rank)).toEqual([1, 2, 3]);
		expect(body.items.map((r) => r.globalRank)).toEqual([3, 5, 7]);
		expect(body.rows).toEqual(body.items);
		expect(body.scope).toEqual({
			kind: "region",
			players: 3,
			region: { id: "sea", name: "Southeast Asia" },
		});
		// British players are in Europe (the game servers' UK region is not a player region).
		const eu = await board<OverallRow>("/overall?region=eu");
		expect(names(eu.items)).toEqual(["de", "gb"]);
		expect(eu.scope.players).toBe(2);
		// A region without players is an empty board, not an error.
		const oce = await board<OverallRow>("/overall?region=oce");
		expect(oce.items).toEqual([]);
		expect(oce.scope).toMatchObject({ kind: "region", players: 0 });
	});

	test("a country, with ?limit=", async () => {
		const body = await board<OverallRow>("/overall?country=SG&limit=1");
		expect(names(body.items)).toEqual(["sg"]);
		expect(body.items[0]).toMatchObject({ globalRank: 3, rank: 1 });
		expect(body.scope).toEqual({
			country: { code: "SG", name: "Singapore" },
			kind: "country",
			players: 2,
			region: { id: "sea", name: "Southeast Asia" },
		});
	});

	test("casino, dodgeball and activity take the same scope", async () => {
		// The arcade board lists winners: everybody has won one coinflip.
		const winners = await ProfileModel.find().select("userId").lean();
		await CoinflipModel.collection.insertMany(
			winners.map(({ userId }, number) => ({
				ended: true,
				number,
				winnerId: userId,
			}))
		);
		const casino = await board<{ player: { name: string }; rank: number }>(
			"/casino?region=eu"
		);
		expect(names(casino.items).sort()).toEqual(["de", "gb"]);
		expect(casino.scope).toMatchObject({ kind: "region", players: 2 });

		const dodgeball = await board<DodgeballRow>("/dodgeball?country=SG");
		expect(names(dodgeball.items)).toEqual(["sg-legacy", "sg"]);
		expect(dodgeball.items.map((r) => r.rank)).toEqual([1, 2]);
		expect(names((await board<DodgeballRow>("/dodgeball")).items)).toEqual([
			"gb",
			"sg-legacy",
			"sg",
		]);

		const res = await get(`${BOARDS}/activity?region=sea`);
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			available: true,
			items: [],
			scope: { kind: "region", region: { id: "sea" } },
		});
	});
});

describe("standings", () => {
	test("countries: totals, average, region and top player", async () => {
		const res = await get(`${BOARDS}/countries`);
		expect(res.status).toBe(200);
		const { items, rows } = (await res.json()) as {
			items: CountryRow[];
			rows: CountryRow[];
		};
		expect(rows).toEqual(items);
		expect(
			items.map((r) => [r.code, r.players, r.score, r.averageScore, r.region])
		).toEqual([
			["SG", 2, 1400, 700, "sea"],
			["DE", 1, 1000, 1000, "eu"],
			["GB", 1, 800, 800, "eu"],
			["MY", 1, 700, 700, "sea"],
			["US", 1, 600, 600, "na"],
		]);
		expect(items[0]?.topPlayer).toMatchObject({
			player: { name: "sg", steamId: players.sg?.steamId },
			score: 900,
		});
	});

	test("regions: every region, sums of their countries, public cache", async () => {
		const res = await get(`${BOARDS}/regions`);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public");
		const { items } = (await res.json()) as RegionStandings;
		expect(items).toHaveLength(7);
		expect(
			items.slice(0, 3).map((r) => [r.id, r.rank, r.players, r.score])
		).toEqual([
			["sea", 1, 3, 2100],
			["eu", 2, 2, 1800],
			["na", 3, 1, 600],
		]);
		expect(items[0]).toMatchObject({ averageScore: 700, countries: 2 });
		expect(items[0]?.topPlayer?.player.name).toBe("sg");
		expect(items.slice(3).every((r) => r.players === 0)).toBe(true);
	});
});

describe("GET /leaderboards/me", () => {
	test("needs a session", async () => {
		const res = await get(`${BOARDS}/me`);
		expect(res.status).toBe(401);
	});

	test("the signed-in player's ranks; never publicly cached", async () => {
		const res = await get(`${BOARDS}/me`, players.sgLegacy);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control") ?? "").not.toContain("public");
		const body = (await res.json()) as PlayerStanding;
		expect(body).toMatchObject({
			country: { code: "SG", name: "Singapore" },
			ranking: {
				country: { rank: 2, total: 2 },
				overall: { rank: 7 },
				region: { rank: 3, total: 3 },
			},
			region: { id: "sea", name: "Southeast Asia" },
			score: 500,
			steamId: players.sgLegacy?.steamId,
		});
	});

	test("a player without a country has an overall rank only", async () => {
		const res = await get(`${BOARDS}/me`, players.none);
		expect(await res.json()).toMatchObject({
			country: null,
			ranking: { country: null, overall: { rank: 1 }, region: null },
			region: null,
		});
	});
});

describe("profile", () => {
	test("GET /social/profiles/:steamId carries the region rank", async () => {
		const res = await get(`/api/social/profiles/${players.gb?.steamId}`);
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			ranking: { country: unknown; region: unknown };
		};
		expect(body.ranking.region).toEqual({
			id: "eu",
			name: "Europe",
			rank: 2,
			total: 2,
		});
		expect(body.ranking.country).toEqual({
			code: "GB",
			name: "United Kingdom",
			rank: 1,
			total: 1,
		});
	});
});
