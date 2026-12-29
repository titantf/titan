// bun test apps/server/src/services/stats
// The stats read side: the bounded cache, the legacy formulas, the
// leaderboards and the world map. Other packages' collections are seeded with
// raw documents using their real field names, so a field rename in an owning
// package fails here instead of silently turning a dashboard tile into 0.
// The statistics page and the server-stat job are in statistics.test.ts;
// shared setup in stats.fixtures.ts.
import { describe, expect, test } from "bun:test";
import {
	CoinflipModel,
	ForumCommentLikeModel,
	ForumCommentModel,
	ForumReactionModel,
	ForumSubscriptionModel,
	ForumThreadModel,
	GameServerModel,
	JackpotModel,
	LotteryModel,
	PostLikeModel,
	PostModel,
	PostSubscriptionModel,
	SafeModel,
} from "@hype/db";
import { activityLeaderboard } from "./activity-leaderboard";
import { cached, cacheSize, MAX_CACHE_ENTRIES } from "./cache";
import { casinoLeaderboard } from "./casino-leaderboard";
import {
	countryCode,
	countryName,
	countryStoredValues,
	isUnknownCountry,
} from "./countries";
import {
	activityScore,
	calculateLevel,
	cleanHostname,
	clusterDisconnects,
	emptyActivityCounts,
	kdr,
} from "./formulas";
import { countryLeaderboard, overallLeaderboard } from "./leaderboards";
import {
	ago,
	makeProfile,
	ObjectId,
	seed,
	setupStatsDatabase,
} from "./stats.fixtures";
import { worldMap } from "./worldmap";

setupStatsDatabase();

describe("cache", () => {
	test("is bounded: user-supplied detail keys cannot grow it forever", async () => {
		await Promise.all(
			Array.from({ length: MAX_CACHE_ENTRIES + 50 }, (_, i) =>
				cached(`detail:${i}`, 60_000, async () => i)
			)
		);
		expect(cacheSize()).toBeLessThanOrEqual(MAX_CACHE_ENTRIES);
		// The newest key survives; the oldest was evicted and recomputes.
		expect(
			await cached(`detail:${MAX_CACHE_ENTRIES + 49}`, 60_000, async () => -1)
		).toBe(MAX_CACHE_ENTRIES + 49);
		expect(await cached("detail:0", 60_000, async () => -1)).toBe(-1);
	});
});

describe("formulas", () => {
	test("CalculateLevel matches legacy tiers", () => {
		expect(calculateLevel(0)).toBe(1);
		expect(calculateLevel(999)).toBe(1);
		expect(calculateLevel(2000)).toBe(2);
		expect(calculateLevel(25_000)).toBe(25);
		expect(calculateLevel(44_999)).toBe(25);
		expect(calculateLevel(45_000)).toBe(26);
		expect(calculateLevel(125_000)).toBe(30);
	});

	test("KDR divides by 1 when deaths <= 0", () => {
		expect(kdr(10, 0)).toBe(10);
		expect(kdr(10, 3)).toBe(3.33);
		expect(kdr(0, 5)).toBe(0);
	});

	test("activity score uses the legacy weights", () => {
		const counts = {
			...emptyActivityCounts(),
			commentLikes: 2, // 5
			comments: 3, // 3
			forumCommentLikes: 10, // 1
			posts: 2, // 20
			subscribed: 5, // 1
			threads: 1, // 20
		};
		expect(activityScore(counts)).toBe(50);
	});

	test("hostname cleaning", () => {
		expect(cleanHostname("Titan.TF | Mann vs Machine ◄Asia►")).toBe(
			"Mann vs Machine Asia"
		);
		expect(cleanHostname("Attack on Teufort Official Server - Hub | AOT")).toBe(
			"Hub / AOT"
		);
		expect(cleanHostname("  ✦ Plain ✦ ")).toBe("Plain");
	});

	test("mass-disconnect clustering (same ip+map, < 30 s chain)", () => {
		const row = (id: string, seconds: number, ip = "a", map = "m") => ({
			at: new Date(seconds * 1000).toISOString(),
			id,
			ip,
			map,
			server: ip,
			sessionTime: 600,
		});
		const clusters = clusterDisconnects([
			row("1", 100),
			row("2", 110),
			row("3", 135), // 25 s after #2 → chained
			row("4", 170), // 35 s after #3 → new leader, alone
			row("5", 112, "b"),
		]);
		expect(clusters).toHaveLength(1);
		expect(clusters[0]?.leader.id).toBe("1");
		expect(clusters[0]?.members.map((m) => [m.id, m.gap])).toEqual([
			["2", 10],
			["3", 25],
		]);
	});

	test("country normalisation (legacy names + ISO2)", () => {
		expect(countryCode("Germany")).toBe("DE");
		expect(countryCode("de")).toBe("DE");
		expect(countryCode("Taiwan, Province of China")).toBe("TW");
		expect(countryCode("Unknown Country")).toBeNull();
		expect(countryCode("")).toBeNull();
		expect(countryName("SG")).toBe("Singapore");
	});

	test("the old code of the Netherlands Antilles is Curaçao", () => {
		for (const stored of ["AN", "an", "CW", "Netherlands Antilles"]) {
			expect(countryCode(stored)).toBe("CW");
			expect(countryName(stored)).toBe("Curaçao");
		}
		expect(countryStoredValues("CW").sort()).toEqual([
			"AN",
			"CW",
			"Curaçao",
			"Netherlands Antilles",
		]);
	});

	test("country normalisation: every spelling the legacy site stored", () => {
		// The values of real profiles that had no code before (30 Nov 2026).
		const stored: [string, string][] = [
			["Russia", "RU"],
			["Russian Federation", "RU"],
			["Czechia", "CZ"],
			["Czech Republic", "CZ"],
			["South Korea", "KR"],
			["Korea, Republic of", "KR"],
			["Republic of Lithuania", "LT"],
			["Republic of Moldova", "MD"],
			["Moldova", "MD"],
			["Iran", "IR"],
			["Brunei", "BN"],
			["North Macedonia", "MK"],
			["Reunion", "RE"],
			["Macao", "MO"],
			["Hashemite Kingdom of Jordan", "JO"],
			["Aruba", "AW"],
			["Laos", "LA"],
			["Palestine", "PS"],
			["Åland", "AX"],
			["Libya", "LY"],
			["Syria", "SY"],
			["France, Metropolitan", "FR"],
			["Curaçao", "CW"],
			["Tanzania", "TZ"],
			["Saint Martin", "MF"],
			["Kosovo", "XK"],
			["Congo, The Democratic Republic of the", "CD"],
		];
		for (const [name, code] of stored) {
			expect([name, countryCode(name)]).toEqual([name, code]);
		}
		expect(countryCode("xk")).toBe("XK");
	});

	test("country names: the common name, whatever is stored", () => {
		expect(countryName("Russian Federation")).toBe("Russia");
		expect(countryName("RU")).toBe("Russia");
		expect(countryName("Korea, Republic of")).toBe("South Korea");
		expect(countryName("Curaçao")).toBe("Curaçao");
		expect(countryName("Atlantis")).toBe("Atlantis");
		expect(countryName("Unknown Country")).toBe("");
	});

	test("GeoIP placeholders are no country", () => {
		for (const value of [
			"",
			"Unknown Country",
			"Anonymous Proxy",
			"Satellite Provider",
			"Europe",
			"Asia/Pacific Region",
			"GeoIP City Edition, Rev 1",
			"GeoIP Country Edition",
		]) {
			expect([value, isUnknownCountry(value)]).toEqual([value, true]);
			expect(countryCode(value)).toBeNull();
			expect(countryStoredValues(value)).toEqual([]);
		}
	});

	test("stored values of one country, for filters", () => {
		expect(countryStoredValues("Russia").sort()).toEqual([
			"RU",
			"Russia",
			"Russian Federation",
		]);
		expect(countryStoredValues("kr").sort()).toEqual([
			"KR",
			"Korea, Republic of",
			"South Korea",
			"kr",
		]);
		expect(countryStoredValues("Atlantis")).toEqual(["Atlantis"]);
	});
});

describe("leaderboards", () => {
	test("overall: score order, level, KDR, credits in cents", async () => {
		await makeProfile({ name: "low", score: 500 });
		await makeProfile({
			credits: 1234,
			name: "top",
			score: 50_000,
			stats: { deaths: 0, kills: 7 },
		});
		await makeProfile({
			name: "mid",
			score: 3000,
			stats: { deaths: 4, kills: 10 },
		});
		const rows = await overallLeaderboard(10);
		expect(rows.map((r) => r.player.name)).toEqual(["top", "mid", "low"]);
		expect(rows[0]).toMatchObject({
			credits: 1234,
			kdr: 7,
			level: 26,
			rank: 1,
		});
		expect(rows[1]).toMatchObject({ kdr: 2.5, level: 3 });
	});

	test("overall: unsafe name colours are dropped", async () => {
		await makeProfile({ name: "x", nameColor: "red;background:url(x)" });
		await makeProfile({ name: "y", nameColor: "ff00aa", score: 1 });
		const rows = await overallLeaderboard(10);
		expect(rows.find((r) => r.player.name === "x")?.player.nameColor).toBe("");
		expect(rows.find((r) => r.player.name === "y")?.player.nameColor).toBe(
			"#ff00aa"
		);
	});

	test("countries: merges legacy names with ISO2 codes, skips unknown", async () => {
		await makeProfile({ country: "Germany", score: 1000, stats: { kills: 4 } });
		await makeProfile({ country: "DE", score: 2000, stats: { deaths: 2 } });
		await makeProfile({ country: "Singapore", score: 100 });
		await makeProfile({ country: "Unknown Country", score: 99_999 });
		const rows = await countryLeaderboard();
		expect(rows.map((r) => r.code)).toEqual(["DE", "SG"]);
		expect(rows[0]).toMatchObject({
			kdr: 2,
			level: 3,
			name: "Germany",
			players: 2,
			score: 3000,
		});
	});

	test("countries: one row for a country stored under several names", async () => {
		await makeProfile({ country: "Russia", score: 1000 });
		await makeProfile({ country: "Russian Federation", score: 2000 });
		await makeProfile({ country: "RU", score: 500 });
		await makeProfile({ country: "Anonymous Proxy", score: 99_999 });
		const rows = await countryLeaderboard();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			code: "RU",
			name: "Russia",
			players: 3,
			score: 3500,
		});
	});

	test("overall: the row carries the code and the common name", async () => {
		await makeProfile({ country: "South Korea", name: "kr", score: 10 });
		const [row] = await overallLeaderboard(10);
		expect(row?.country).toEqual({ code: "KR", name: "South Korea" });
	});

	test("casino: coinflip/jackpot/safe/lottery records from the casino models", async () => {
		const a = await makeProfile({ name: "a", score: 10 });
		const b = await makeProfile({ name: "b", score: 5 });
		await seed(CoinflipModel, [
			{
				ended: true,
				hostId: a.userId,
				participantId: b.userId,
				winnerId: a.userId,
			},
			{
				ended: true,
				hostId: b.userId,
				participantId: a.userId,
				winnerId: a.userId,
			},
			{
				ended: true,
				hostId: a.userId,
				participantId: b.userId,
				winnerId: b.userId,
			},
			{ ended: false, hostId: a.userId, participantId: null }, // open flip: not a loss
		]);
		await seed(JackpotModel, [{ ended: true, round: 1, winnerId: b.userId }]);
		await seed(SafeModel, [
			{ status: "unlocked", winnerId: a.userId },
			{ status: "unlocked", winnerId: a.userId },
		]);
		await seed(LotteryModel, [{ status: "drawn", winnerId: b.userId }]);
		const rows = await casinoLeaderboard(25);
		const ra = rows.find((r) => r.player.name === "a");
		const rb = rows.find((r) => r.player.name === "b");
		expect(ra).toMatchObject({
			coinflipLosses: 1,
			coinflipWins: 2,
			jackpotWins: 0,
			lotteriesWon: 0,
			rank: 1,
			safesOpened: 2,
			wins: 4,
		});
		expect(rb).toMatchObject({
			coinflipLosses: 2,
			coinflipWins: 1,
			jackpotWins: 1,
			lotteriesWon: 1,
			rank: 2,
			safesOpened: 0,
			wins: 3,
		});
	});

	test("casino: ranks by arcade wins, not by score, and only winners (#5122)", async () => {
		await makeProfile({ name: "rich", score: 1_000_000 });
		const one = await makeProfile({ name: "one", score: 900 });
		const three = await makeProfile({ name: "three", score: 1 });
		const won = { ended: true, winnerId: three.userId };
		await seed(JackpotModel, [
			{ ...won, round: 1 },
			{ ...won, round: 2 },
			{ ended: true, round: 3, winnerId: one.userId },
			{ ended: false, round: 4 },
		]);
		await seed(LotteryModel, [
			{ status: "drawn", winnerId: three.userId },
			{ status: "drawn", winnerId: null },
			// A winner whose site profile is gone has no card.
			{ status: "drawn", winnerId: new ObjectId() },
		]);
		const rows = await casinoLeaderboard(25);
		expect(rows.map((r) => [r.rank, r.player.name, r.wins])).toEqual([
			[1, "three", 3],
			[2, "one", 1],
		]);
		expect(await casinoLeaderboard(1)).toHaveLength(1);
	});

	test("activity: visible posts/threads, likes given vs received (not self)", async () => {
		const a = await makeProfile({ name: "a" });
		const b = await makeProfile({ name: "b" });
		const p1 = new ObjectId();
		const p2 = new ObjectId();
		const gone = new ObjectId();
		await seed(PostModel, [
			{ _id: p1, authorId: a.userId, deleted: 0 },
			{ _id: p2, authorId: a.userId }, // legacy row without `deleted`
			{ _id: gone, authorId: a.userId, deleted: 2 }, // removed by staff
			{ authorId: b.userId, deleted: 1 },
		]);
		await seed(PostLikeModel, [
			{ postId: p1, userId: b.userId },
			{ postId: p1, userId: a.userId }, // self-like: given, not received
			{ postId: gone, userId: b.userId }, // on a deleted post: ignored
		]);
		await seed(PostSubscriptionModel, [{ postId: p2, userId: b.userId }]);
		const thread = new ObjectId();
		await seed(ForumThreadModel, [
			{ _id: thread, authorId: b.userId, deleted: 0 },
		]);
		await seed(ForumReactionModel, [{ threadId: thread, userId: a.userId }]);
		const fc = new ObjectId();
		await seed(ForumCommentModel, [
			{ _id: fc, authorId: a.userId, deleted: 0, threadId: thread },
			{ authorId: a.userId, deleted: 2, threadId: thread },
		]);
		await seed(ForumCommentLikeModel, [{ commentId: fc, userId: b.userId }]);
		await seed(ForumSubscriptionModel, [
			{ threadId: thread, userId: a.userId },
		]);
		const { available, rows } = await activityLeaderboard(25);
		expect(available).toBe(true);
		const ra = rows.find((r) => r.player.name === "a");
		const rb = rows.find((r) => r.player.name === "b");
		expect(ra).toMatchObject({
			forumComments: 1,
			forumCommentLikes: 1,
			postLiked: 1,
			postLikes: 1,
			posts: 2,
			threadsReacted: 1,
			threadsSubscribed: 1,
		});
		expect(rb).toMatchObject({
			forumCommentLiked: 1,
			forumThreadReactions: 1,
			postLiked: 1,
			posts: 0,
			subscribed: 1,
			threads: 1,
		});
		expect(rows[0]?.rank).toBe(1);
	});
});

describe("world map", () => {
	test("all-time vs 24 h counts by ISO2, markers from the server registry", async () => {
		await makeProfile({ country: "Germany", lastSeenWebAt: new Date() });
		await makeProfile({ country: "DE", lastSeenWebAt: ago(3 * 86_400_000) });
		await makeProfile({ country: "", lastPlayedAt: new Date() });
		await seed(GameServerModel, [
			{ address: "1.2.3.4:27015", countryId: "SG", enabled: true },
			{ address: "1.2.3.4:27016", countryId: "SG" },
			{ address: "5.6.7.8:27015", countryId: "FR", enabled: true },
			{ address: "5.6.7.8:27016", countryId: "FR", enabled: false },
		]);
		const data = await worldMap();
		expect(data.allTime).toEqual({ countries: { DE: 2 }, total: 3 });
		expect(data.last24h).toEqual({ countries: { DE: 1 }, total: 2 });
		expect(data.markerSource).toBe("heartbeat");
		expect(data.markers.find((m) => m.id === "SG")?.servers).toBe(2);
		expect(data.markers.find((m) => m.id === "FR")?.servers).toBe(1);
	});

	test("the servers in Hong Kong and Malaysia have a pin too", async () => {
		await seed(GameServerModel, [
			{ address: "1.2.3.4:27015", countryId: "HK", enabled: true },
			{ address: "5.6.7.8:27015", countryId: "MY", enabled: true },
			{ address: "5.6.7.8:27016", countryId: "MY", enabled: true },
		]);
		const { markers } = await worldMap();
		const pins = markers.map((m) => [m.id, m.name, m.servers]);
		expect(pins.sort()).toEqual([
			["HK", "Hong Kong", 1],
			["MY", "Malaysia", 2],
		]);
	});

	test("falls back to the legacy markers without registered servers", async () => {
		const data = await worldMap();
		expect(data.markerSource).toBe("legacy");
		expect(data.markers.length).toBeGreaterThan(0);
	});
});
