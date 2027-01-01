// Region and country scopes of the player leaderboards (services): a player
// is only on the boards of their own region and country, ranks restart at 1
// inside a scope, and nobody is hidden or shown differently than on Global.
//   cd apps/server && bun test src/services/stats/regional-boards.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { PLAYER_REGIONS } from "@hype/contracts/player-regions";
import {
	CoinflipModel,
	ForumThreadModel,
	mongoose,
	PostModel,
	ProfileModel,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { activityLeaderboard } from "./activity-leaderboard";
import { clearCache } from "./cache";
import { casinoLeaderboard } from "./casino-leaderboard";
import { COUNTRY_NAMES } from "./country-names";
import { globalRankIndex } from "./global-rank";
import { dodgeballLeaderboard, overallLeaderboard } from "./leaderboards";
import type { Scope } from "./scope";

const { ObjectId } = mongoose.Types;

const SEA: Scope = { kind: "region", region: "sea" };
const EU: Scope = { kind: "region", region: "eu" };
const SG: Scope = { code: "SG", kind: "country" };

let seq = 0;
async function makeProfile(
	name: string,
	country: string,
	score: number,
	fields: Record<string, unknown> = {}
) {
	seq += 1;
	return await ProfileModel.create({
		country,
		name,
		score,
		steamId: String(76_561_198_300_000_000n + BigInt(seq)),
		userId: new ObjectId(),
		...fields,
	});
}

/** Eight players: three in Southeast Asia, two in Europe, one in North America, two without a country. */
async function seedPlayers() {
	const players = {
		de: await makeProfile("de", "DE", 1000),
		gb: await makeProfile("gb", "United Kingdom", 800),
		my: await makeProfile("my", "MY", 700),
		none: await makeProfile("none", "", 5000),
		sg: await makeProfile("sg", "SG", 900),
		// Legacy profiles store the country NAME.
		sgLegacy: await makeProfile("sg-legacy", "Singapore", 500),
		unknown: await makeProfile("unknown", "Unknown Country", 4000),
		us: await makeProfile("us", "US", 600),
	};
	return players;
}

const names = (rows: { player: { name: string } }[]) =>
	rows.map((r) => r.player.name);
const ranks = (rows: { rank: number }[]) => rows.map((r) => r.rank);

beforeAll(async () => {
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

describe("overall board in a scope", () => {
	test("Global is unchanged: everyone, no globalRank field", async () => {
		await seedPlayers();
		const rows = await overallLeaderboard(100);
		expect(names(rows)).toEqual([
			"none",
			"unknown",
			"de",
			"sg",
			"gb",
			"my",
			"us",
			"sg-legacy",
		]);
		expect(ranks(rows)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect(rows.every((r) => !("globalRank" in r))).toBe(true);
	});

	test("a region ranks only its players, from 1, with their global place", async () => {
		await seedPlayers();
		const sea = await overallLeaderboard(100, SEA);
		expect(names(sea)).toEqual(["sg", "my", "sg-legacy"]);
		expect(ranks(sea)).toEqual([1, 2, 3]);
		expect(sea.map((r) => r.globalRank)).toEqual([4, 6, 8]);
		expect(sea.map((r) => r.country.code)).toEqual(["SG", "MY", "SG"]);

		const eu = await overallLeaderboard(100, EU);
		expect(names(eu)).toEqual(["de", "gb"]);
		expect(ranks(eu)).toEqual([1, 2]);
		expect(eu.map((r) => r.globalRank)).toEqual([3, 5]);

		expect(
			names(await overallLeaderboard(100, { kind: "region", region: "na" }))
		).toEqual(["us"]);
		expect(
			await overallLeaderboard(100, { kind: "region", region: "sa" })
		).toEqual([]);
	});

	test("a country ranks its players under both stored spellings", async () => {
		await seedPlayers();
		const sg = await overallLeaderboard(100, SG);
		expect(names(sg)).toEqual(["sg", "sg-legacy"]);
		expect(ranks(sg)).toEqual([1, 2]);
		expect(sg.map((r) => r.globalRank)).toEqual([4, 8]);
		expect(
			names(await overallLeaderboard(100, { code: "GB", kind: "country" }))
		).toEqual(["gb"]);
		expect(
			await overallLeaderboard(100, { code: "FR", kind: "country" })
		).toEqual([]);
	});

	test("every player is on exactly one region board and one country board, or on none", async () => {
		await seedPlayers();
		const regionBoards = await Promise.all(
			PLAYER_REGIONS.map(({ id }) =>
				overallLeaderboard(100, { kind: "region", region: id })
			)
		);
		const onRegions = regionBoards.flatMap(names).sort();
		expect(onRegions).toEqual(["de", "gb", "my", "sg", "sg-legacy", "us"]);
		const countryBoards = await Promise.all(
			Object.keys(COUNTRY_NAMES).map((code) =>
				overallLeaderboard(100, { code, kind: "country" })
			)
		);
		// Players without a country ("none", "unknown") are on the Global board only.
		expect(countryBoards.flatMap(names).sort()).toEqual(onRegions);
	});

	test("the limit applies inside the scope; ties go by _id like on Global", async () => {
		await seedPlayers();
		expect(names(await overallLeaderboard(2, SEA))).toEqual(["sg", "my"]);
		await makeProfile("tie-a", "TH", 700);
		await makeProfile("tie-b", "TH", 700);
		clearCache();
		const sea = await overallLeaderboard(100, SEA);
		// "my" (700) was created before the two Thai players: lower _id first.
		expect(names(sea)).toEqual(["sg", "my", "tie-a", "tie-b", "sg-legacy"]);
		expect(ranks(sea)).toEqual([1, 2, 3, 4, 5]);
		// Their global places follow the same order.
		expect(sea.map((r) => r.globalRank)).toEqual([4, 6, 7, 8, 10]);
	});

	test("private profiles and banned accounts are listed in a scope exactly as on Global", async () => {
		await seedPlayers();
		const banned = await UserModel.create({
			banned: true,
			banReason: "test",
			email: "76561198399999999@steam.invalid",
			name: "banned",
			steamId: "76561198399999999",
		});
		await makeProfile("banned", "SG", 950, { userId: banned._id });
		await makeProfile("private", "SG", 940, {
			settings: { privateProfile: true },
		});
		const global = names(await overallLeaderboard(100));
		const sea = names(await overallLeaderboard(100, SEA));
		const sg = names(await overallLeaderboard(100, SG));
		// The Global board lists both today; the scoped boards neither add nor drop anyone.
		expect(global).toContain("banned");
		expect(global).toContain("private");
		expect(sea.slice(0, 3)).toEqual(["banned", "private", "sg"]);
		expect(sg).toEqual(["banned", "private", "sg", "sg-legacy"]);
		// Same people, same order as Global restricted to the scope.
		expect(sea).toEqual(
			global.filter((name) =>
				["banned", "private", "sg", "my", "sg-legacy"].includes(name)
			)
		);
	});

	test("the global rank index holds the first places only", async () => {
		await seedPlayers();
		const top3 = await globalRankIndex(3);
		expect(top3.size).toBe(3);
		expect([...top3.values()].sort()).toEqual([1, 2, 3]);
	});
});

describe("casino, dodgeball and activity boards in a scope", () => {
	test("casino: the players of the scope with the most arcade wins", async () => {
		const p = await seedPlayers();
		let number = 0;
		const won = (winnerId: unknown, n: number) =>
			Array.from({ length: n }, () => {
				number += 1;
				return { ended: true, number, winnerId };
			});
		await CoinflipModel.collection.insertMany([
			...won(p.none.userId, 5),
			...won(p.de.userId, 4),
			...won(p.my.userId, 3),
			...won(p.sg.userId, 2),
			...won(p.sgLegacy.userId, 1),
		]);
		expect(names(await casinoLeaderboard(25))).toEqual([
			"none",
			"de",
			"my",
			"sg",
			"sg-legacy",
		]);
		const sea = await casinoLeaderboard(25, SEA);
		expect(names(sea)).toEqual(["my", "sg", "sg-legacy"]);
		expect(ranks(sea)).toEqual([1, 2, 3]);
		expect(names(await casinoLeaderboard(1, SEA))).toEqual(["my"]);
		expect(names(await casinoLeaderboard(25, SG))).toEqual(["sg", "sg-legacy"]);
	});

	test("dodgeball: ranked players of the scope by rating, from 1", async () => {
		await makeProfile("de", "DE", 1, { stats: { srDodgeball: 300 } });
		await makeProfile("my", "MY", 1, { stats: { srDodgeball: 200 } });
		await makeProfile("sg", "Singapore", 1, { stats: { srDodgeball: 100 } });
		await makeProfile("sg-unranked", "SG", 9999, {
			stats: { srDodgeball: 0 },
		});
		await makeProfile("none", "", 1, { stats: { srDodgeball: 999 } });
		expect(names(await dodgeballLeaderboard(25))).toEqual([
			"none",
			"de",
			"my",
			"sg",
		]);
		const sea = await dodgeballLeaderboard(25, SEA);
		expect(names(sea)).toEqual(["my", "sg"]);
		expect(ranks(sea)).toEqual([1, 2]);
		expect(sea[0]?.s1.skillRating).toBe(200);
		expect(names(await dodgeballLeaderboard(25, SG))).toEqual(["sg"]);
		expect(names(await dodgeballLeaderboard(25, EU))).toEqual(["de"]);
	});

	test("activity: the top posters of the scope", async () => {
		const p = await seedPlayers();
		let number = 0;
		const posts = (authorId: unknown, n: number) =>
			Array.from({ length: n }, () => {
				number += 1;
				return { authorId, deleted: 0, number };
			});
		await PostModel.collection.insertMany([
			...posts(p.de.userId, 3),
			...posts(p.sg.userId, 2),
			...posts(p.none.userId, 4),
		]);
		await ForumThreadModel.collection.insertMany([
			...posts(p.my.userId, 1),
			...posts(p.sgLegacy.userId, 1),
		]);
		const global = await activityLeaderboard(25);
		expect(names(global.items).sort()).toEqual([
			"de",
			"my",
			"none",
			"sg",
			"sg-legacy",
		]);
		const sea = await activityLeaderboard(25, SEA);
		expect(sea.available).toBe(true);
		// A thread scores 20, a post 10: "my" and "sg-legacy" (20) tie with "sg" (2 posts).
		expect(names(sea.items).sort()).toEqual(["my", "sg", "sg-legacy"]);
		expect(ranks(sea.items)).toEqual([1, 2, 3]);
		expect(sea.rows).toEqual(sea.items);
		// Top 1 of the scope by posts + threads: "sg" (2), not the global top.
		clearCache();
		expect(names((await activityLeaderboard(1, SEA)).items)).toEqual(["sg"]);
		expect(names((await activityLeaderboard(25, EU)).items)).toEqual(["de"]);
		expect(
			(await activityLeaderboard(25, { kind: "region", region: "oce" })).items
		).toEqual([]);
	});

	test("activity: the next player takes the place of a deleted account", async () => {
		const p = await seedPlayers();
		let number = 0;
		const threads = (authorId: unknown, n: number) =>
			Array.from({ length: n }, () => {
				number += 1;
				return { authorId, deleted: 0, number };
			});
		// The threads of a deleted account stay, its profile is gone. More of
		// them than one read of profiles asks for.
		const gone = Array.from({ length: 51 }, () => new ObjectId());
		await ForumThreadModel.collection.insertMany([
			...gone.flatMap((id) => threads(id, 4)),
			...threads(p.de.userId, 3),
			...threads(p.sg.userId, 2),
			...threads(p.us.userId, 1),
		]);
		const { items } = await activityLeaderboard(2);
		expect(names(items)).toEqual(["de", "sg"]);
		expect(ranks(items)).toEqual([1, 2]);
	});
});
