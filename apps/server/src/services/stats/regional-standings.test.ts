// Countries and regions against each other, the player count of a scope and
// a player's own overall / region / country rank (also on the profile view).
//   cd apps/server && bun test src/services/stats/regional-standings.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	mongoose,
	ProfileModel,
	StatisticsSnapshotModel,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { getProfileView, type ProfileView } from "../social/profiles";
import { clearCache } from "./cache";
import { countryLeaderboard } from "./leaderboards";
import {
	playerStanding,
	ranksFromTable,
	standingRanks,
} from "./player-standing";
import { loadRankTable } from "./rank-table";
import {
	countryStandings,
	describeScope,
	regionStandings,
	STANDINGS_TTL_MS,
} from "./standings";
import { dropHeldStandings, STANDINGS_SNAPSHOT_KEY } from "./standings-store";

let seq = 0;
async function makePlayer(name: string, country: string, score: number) {
	seq += 1;
	const steamId = String(76_561_198_400_000_000n + BigInt(seq));
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name,
		steamId,
	});
	await ProfileModel.create({
		country,
		name,
		score,
		steamId,
		userId: new mongoose.Types.ObjectId(String(user._id)),
	});
	return { country, score, steamId };
}

/** SEA: 3 players, 2100 XP. Europe: 3 players, 2100 XP. North America: 1, 600. No country: 2. */
async function seedPlayers() {
	return {
		de: await makePlayer("de", "DE", 1000),
		deLegacy: await makePlayer("de-legacy", "Germany", 300),
		gb: await makePlayer("gb", "GB", 800),
		my: await makePlayer("my", "MY", 700),
		none: await makePlayer("none", "", 5000),
		sg: await makePlayer("sg", "SG", 900),
		sgLegacy: await makePlayer("sg-legacy", "Singapore", 500),
		unknown: await makePlayer("unknown", "Unknown Country", 4000),
		us: await makePlayer("us", "US", 600),
	};
}

beforeAll(async () => {
	// The profile view pulls in services that may already have connected.
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
	await ProfileModel.createIndexes();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	clearCache();
	await clearTestDatabase();
}, 120_000);

describe("country standings", () => {
	test("total XP, players, average XP, region and top player per country", async () => {
		const p = await seedPlayers();
		const rows = await countryLeaderboard();
		// Most total XP first; level totals go by name.
		expect(rows.map((r) => [r.code, r.players, r.score])).toEqual([
			["SG", 2, 1400],
			["DE", 2, 1300],
			["GB", 1, 800],
			["MY", 1, 700],
			["US", 1, 600],
		]);
		expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
		expect(rows.map((r) => r.averageScore)).toEqual([700, 650, 800, 700, 600]);
		expect(rows.map((r) => r.region)).toEqual(["sea", "eu", "eu", "sea", "na"]);
		expect(rows[0]?.topPlayer).toMatchObject({
			player: { name: "sg", steamId: p.sg.steamId },
			score: 900,
		});
		// The best of both spellings of the country.
		expect(rows[1]?.topPlayer).toMatchObject({
			player: { name: "de" },
			score: 1000,
		});
		// The sums equal the players that have a country.
		expect(rows.reduce((sum, r) => sum + r.players, 0)).toBe(7);
		expect(rows.reduce((sum, r) => sum + r.score, 0)).toBe(4800);
	});

	test("the top player of a country is the board's number 1 (ties: lower _id)", async () => {
		await makePlayer("first", "FR", 400);
		await makePlayer("second", "France", 400);
		await makePlayer("low", "FR", 100);
		const [fr] = await countryLeaderboard();
		expect(fr).toMatchObject({ code: "FR", players: 3, score: 900 });
		expect(fr?.averageScore).toBe(300);
		expect(fr?.topPlayer?.player.name).toBe("first");
	});

	test("an empty site has no countries and seven empty regions", async () => {
		expect(await countryLeaderboard()).toEqual([]);
		const regions = await regionStandings();
		expect(regions).toHaveLength(7);
		expect(regions.every((r) => r.players === 0 && r.topPlayer === null)).toBe(
			true
		);
	});
});

describe("the stored count (#2599)", () => {
	/** The players counted in France, as a server that has just started shows. */
	const afterRelease = async () => {
		clearCache();
		return (await countryStandings()).map((row) => row.players);
	};

	test("a release starts from it and counts again once it is too old", async () => {
		await makePlayer("first", "FR", 400);
		const counted = await countryStandings();
		await makePlayer("second", "FR", 500);

		clearCache();
		expect(await countryStandings()).toEqual(counted);

		await StatisticsSnapshotModel.updateOne(
			{ key: STANDINGS_SNAPSHOT_KEY },
			{ $set: { generatedAt: new Date(Date.now() - STANDINGS_TTL_MS) } }
		);
		expect(await afterRelease()).toEqual([2]);
		// The new count is the stored one now.
		await makePlayer("third", "FR", 600);
		expect(await afterRelease()).toEqual([2]);
	});

	test("a dropped one is counted again", async () => {
		await makePlayer("first", "FR", 400);
		expect(await afterRelease()).toEqual([1]);
		await makePlayer("second", "FR", 500);
		await dropHeldStandings();
		expect(await afterRelease()).toEqual([2]);
	});
});

describe("region standings and scope player counts", () => {
	test("regions sum their countries; level regions keep the display order", async () => {
		await seedPlayers();
		const regions = await regionStandings();
		// SEA and Europe both have 2100 XP: Southeast Asia comes first in the list.
		expect(regions.map((r) => r.id).slice(0, 3)).toEqual(["sea", "eu", "na"]);
		expect(regions[0]).toMatchObject({
			averageScore: 700,
			countries: 2,
			name: "Southeast Asia",
			players: 3,
			rank: 1,
			score: 2100,
		});
		expect(regions[0]?.topPlayer?.player.name).toBe("sg");
		expect(regions[1]).toMatchObject({
			averageScore: 700,
			countries: 2,
			name: "Europe",
			players: 3,
			rank: 2,
			score: 2100,
		});
		expect(regions[1]?.topPlayer?.player.name).toBe("de");
		expect(regions[2]).toMatchObject({ countries: 1, players: 1, score: 600 });
		// Regions and countries count the same players.
		const countries = await countryStandings();
		expect(regions.reduce((sum, r) => sum + r.players, 0)).toBe(
			countries.reduce((sum, c) => sum + c.players, 0)
		);
		expect(regions.reduce((sum, r) => sum + r.score, 0)).toBe(4800);
	});

	test("a scope is described with its player count", async () => {
		await seedPlayers();
		expect(await describeScope({ kind: "region", region: "sea" })).toEqual({
			kind: "region",
			players: 3,
			region: { id: "sea", name: "Southeast Asia" },
		});
		expect(await describeScope({ code: "DE", kind: "country" })).toEqual({
			country: { code: "DE", name: "Germany" },
			kind: "country",
			players: 2,
			region: { id: "eu", name: "Europe" },
		});
		expect(await describeScope({ code: "JP", kind: "country" })).toMatchObject({
			country: { code: "JP", name: "Japan" },
			players: 0,
			region: { id: "asia", name: "Asia" },
		});
		const global = await describeScope({ kind: "global" });
		expect(global.kind).toBe("global");
		expect(global.players).toBe(await ProfileModel.estimatedDocumentCount());
	});
});

describe("a player's own ranks", () => {
	test("overall, region and country rank (score >= mine, both spellings)", async () => {
		const p = await seedPlayers();
		const ranks = await standingRanks(p.sgLegacy);
		expect(ranks.region).toEqual({
			id: "sea",
			name: "Southeast Asia",
			rank: 3,
			total: 3,
		});
		expect(ranks.country).toEqual({
			code: "SG",
			name: "Singapore",
			rank: 2,
			total: 2,
		});
		expect(ranks.overall.rank).toBe(8);

		const de = await standingRanks(p.de);
		expect(de.region).toMatchObject({ id: "eu", rank: 1, total: 3 });
		expect(de.country).toMatchObject({ code: "DE", rank: 1, total: 2 });
		expect(de.overall.rank).toBe(3);
	});

	test("no country: an overall rank only", async () => {
		const p = await seedPlayers();
		const both = await Promise.all([
			standingRanks(p.none),
			standingRanks(p.unknown),
		]);
		for (const ranks of both) {
			expect(ranks.region).toBeNull();
			expect(ranks.country).toBeNull();
			expect(ranks.overall.rank).toBeGreaterThan(0);
		}
	});

	test("players level on XP share a rank", async () => {
		await makePlayer("a", "TH", 300);
		const b = await makePlayer("b", "VN", 300);
		await makePlayer("c", "PH", 900);
		const ranks = await standingRanks(b);
		expect(ranks.region).toMatchObject({ id: "sea", rank: 3, total: 3 });
		expect(ranks.country).toMatchObject({ code: "VN", rank: 1, total: 1 });
	});

	test("the shared rank table gives the same ranks as counting (#1481)", async () => {
		const players = Object.values(await seedPlayers());
		players.push(await makePlayer("level", "MY", 700));
		players.push(await makePlayer("legacy-name", "Atlantis", 50));
		const table = await loadRankTable();
		const counted = await Promise.all(players.map((p) => standingRanks(p)));
		expect(players.map((p) => ranksFromTable(table, p))).toEqual(counted);
		// XP won since the table was read: first, never place 0.
		expect(
			ranksFromTable(table, { country: "SG", score: 9000 }).overall
		).toEqual({ rank: 1, total: players.length });
	});

	test("the shared rank table leaves out a player without an XP number", async () => {
		const { us } = await seedPlayers();
		await makePlayer("second", "GB", 800);
		await ProfileModel.collection.updateOne(
			{ steamId: us.steamId },
			{ $unset: { score: 1 } }
		);
		const { countries, everyone } = await loadRankTable();
		expect(everyone.total).toBe(9);
		expect(countries.has("US")).toBe(false);
		// Both spellings, and two players with the same XP.
		expect(countries.get("DE")?.total).toBe(2);
		expect([...(countries.get("GB")?.atLeast ?? [])]).toEqual([2]);
	});

	test("XP won since the shared table was read does not skip a place (#2915)", async () => {
		const { sgLegacy } = await seedPlayers();
		const table = await loadRankTable();
		// 500 in the table, 850 now: behind 5000, 4000, 1000 and sg's 900.
		await ProfileModel.updateOne(
			{ steamId: sgLegacy.steamId },
			{ $set: { score: 850 } }
		);
		const now = { ...sgLegacy, score: 850 };
		const ranks = ranksFromTable(table, now);
		expect(ranks.overall.rank).toBe(5);
		expect(ranks.region).toMatchObject({ rank: 2, total: 3 });
		expect(ranks.country).toMatchObject({ rank: 2, total: 2 });
		expect(ranks).toEqual(await standingRanks(now));
	});

	test("GET /leaderboards/me body: country, region and plain ranks", async () => {
		const p = await seedPlayers();
		expect(await playerStanding(p.my)).toEqual({
			country: { code: "MY", name: "Malaysia" },
			ranking: {
				country: { rank: 1, total: 1 },
				overall: { rank: 6, total: expect.any(Number) },
				region: { rank: 2, total: 3 },
			},
			region: { id: "sea", name: "Southeast Asia" },
			score: 700,
			steamId: p.my.steamId,
		});
		expect(await playerStanding(p.none)).toMatchObject({
			country: null,
			ranking: { country: null, region: null },
			region: null,
			score: 5000,
		});
	});

	test("the profile view carries the region rank next to the country rank", async () => {
		const p = await seedPlayers();
		const view = (await getProfileView(p.gb.steamId, null)) as ProfileView;
		expect(view.ranking.region).toEqual({
			id: "eu",
			name: "Europe",
			rank: 2,
			total: 3,
		});
		expect(view.ranking.country).toEqual({
			code: "GB",
			name: "United Kingdom",
			rank: 1,
			total: 1,
		});
		const none = (await getProfileView(p.none.steamId, null)) as ProfileView;
		expect(none.ranking.region).toBeNull();
		expect(none.ranking.country).toBeNull();
		expect(none.ranking.overall.rank).toBe(1);
	});
});
