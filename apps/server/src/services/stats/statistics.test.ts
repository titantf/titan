// bun test apps/server/src/services/stats
// The statistics page: the save-server-stat job, the statistics overview and
// the stored snapshot. Collections of other packages are seeded raw with
// their real field names (stats.fixtures.ts), like stats.test.ts.
import { describe, expect, test } from "bun:test";
import type { SeriesPoint } from "@hype/contracts/stats";
import {
	CasinoCounterModel,
	ChatMessageModel,
	CouponClaimModel,
	DonationModel,
	EmoteModel,
	ExchangeOrderModel,
	ForumCommentModel,
	ForumReactionModel,
	ForumThreadModel,
	GameServerModel,
	InventoryItemModel,
	PostLikeModel,
	PostModel,
	ReplyModel,
	ServerConnectModel,
	ServerDisconnectModel,
	ServerPlaytimeModel,
	ServerStatHourModel,
	ServerStatModel,
	StatisticsSnapshotModel,
	StoreItemModel,
} from "@hype/db";
import { seedLive } from "../servers/live-state/testing";
import { MASS_DISCONNECT_REASON } from "./formulas";
import { SERVER_STAT_SLOT_MS, saveServerStats } from "./server-stat";
import {
	computeStatistics,
	getStatisticsSnapshot,
	randomAvatars,
	refreshStatisticsOnce,
	STATISTICS_KEY,
} from "./statistics";
import { chat, games as gamesPlayed, players } from "./statistics-series";
import { disconnectClusters } from "./statistics-servers";
import {
	ago,
	makeProfile,
	ObjectId,
	seed,
	setupStatsDatabase,
} from "./stats.fixtures";

setupStatsDatabase();

describe("banner avatars", () => {
	test("gives only players with a picture, and no more than asked", async () => {
		const withPicture = ["a.jpg", "b.jpg", "c.jpg"];
		for (const avatar of [...withPicture, "", undefined]) {
			// biome-ignore lint/performance/noAwaitInLoops: five small writes
			await makeProfile(avatar === undefined ? {} : { avatar });
		}
		expect((await randomAvatars(10)).toSorted()).toEqual(withPicture);
		const two = await randomAvatars(2);
		expect(two).toHaveLength(2);
		expect(withPicture).toEqual(expect.arrayContaining(two));
	});
});

describe("save-server-stat job", () => {
	test("snapshots live servers + 'all' row and is idempotent per slot", async () => {
		const [n1, n2, n3] = [new ObjectId(), new ObjectId(), new ObjectId()];
		await seed(GameServerModel, [
			{ _id: n1, address: "sg:1", countryId: "SG" },
			{ _id: n2, address: "de:1", countryId: "DE" },
			{ _id: n3, address: "fr:1", countryId: "FR" },
		]);
		const now = new Date();
		const at = (ms: number) => new Date(now.getTime() - ms);
		await seedLive(
			n1,
			{ bots: 1, hostname: "old", map: "x", players: 1 },
			at(60_000)
		);
		await seedLive(
			n1,
			{
				bots: 2,
				hostname: "Titan.TF | MvM ◄SG►",
				map: "mvm_decoy",
				players: 10,
			},
			now
		);
		await seedLive(n2, { hostname: "DE", map: "pl_upward", players: 5 }, now);
		// stale (> 180 s, no A2S poller) → offline
		await seedLive(n3, { hostname: "FR", map: "x", players: 99 }, at(200_000));
		const [first, concurrent] = await Promise.all([
			saveServerStats(now),
			saveServerStats(now),
		]);
		// A re-run a second later, kept inside the same slot when `now` sits in
		// the slot's last second (the test used to fail at :x4:59.xxx).
		const slotEnd =
			(Math.floor(now.getTime() / SERVER_STAT_SLOT_MS) + 1) *
			SERVER_STAT_SLOT_MS;
		const second = await saveServerStats(
			new Date(Math.min(now.getTime() + 1000, slotEnd - 1))
		);
		expect(first).toMatchObject({ bots: 2, players: 15, servers: 2 });
		expect(concurrent).toMatchObject({ players: 15 });
		expect(second.slot.getTime()).toBe(first.slot.getTime());
		const rows = await ServerStatModel.find({}).lean();
		expect(rows).toHaveLength(3);
		expect(rows.find((r) => r.ip === "all")).toMatchObject({
			bots: 2,
			map: "-",
			players: 17,
		});
		const sg = rows.find((r) => r.ip === "sg:1");
		expect(sg?.name).toBe("SG - MvM SG");
		// A sample counts everyone: 10 people and 2 bots (#1526).
		expect(sg).toMatchObject({ bots: 2, players: 12 });
		expect(String(sg?.serverId)).toBe(String(n1));
	});

	test("no live servers still records an empty 'all' row", async () => {
		const result = await saveServerStats();
		expect(result).toMatchObject({ bots: 0, players: 0, servers: 0 });
		expect(await ServerStatModel.countDocuments({ ip: "all" })).toBe(1);
	});
});

describe("statistics overview", () => {
	test("each metric reads its owning model with real units and statuses", async () => {
		const u = await makeProfile({ country: "SG", score: 1000 });
		const user = u.userId;
		await seed(DonationModel, [
			{ amountCents: 1234, currency: "SGD", userId: user },
			{ amountCents: 1000, userId: user }, // legacy row: SGD default
			{ amountCents: 500, currency: "USD", userId: user },
		]);
		await seed(ExchangeOrderModel, [
			{ amount: 18, status: "delivered", type: "Withdraw Gems", userId: user },
			{ amount: 900, status: "pending", type: "Withdraw Gems", userId: user },
			{ amount: 900, status: "refunded", type: "Withdraw Gems", userId: user },
			{ amount: 900, status: "delivered", type: "Buy Gems", userId: user },
			{ amount: 9000, status: "failed", type: "Buy Gems", userId: user },
		]);
		await seed(CasinoCounterModel, [
			{ key: "bts_tried", value: 7 },
			{ key: "seq:safe", value: 1000 },
			{ key: "seq:lottery", value: 500 },
			{ key: "seq:giveaway", value: 300 },
		]);
		const post = new ObjectId();
		await seed(PostModel, [
			{ _id: post, authorId: user, deleted: 0 },
			{ authorId: user, deleted: 1 },
			{ authorId: user, deleted: 2 },
		]);
		await seed(ReplyModel, [
			{ authorId: user, deleted: 0, postId: post },
			{ authorId: user, deleted: 2, postId: post },
		]);
		await seed(PostLikeModel, [{ postId: post, userId: user }]);
		const thread = new ObjectId();
		await seed(ForumThreadModel, [
			{ _id: thread, authorId: user, deleted: 0 },
			{ authorId: user, deleted: 2 },
		]);
		await seed(ForumCommentModel, [
			{ authorId: user, deleted: 0, threadId: thread },
			{ authorId: user, deleted: 2, threadId: thread },
		]);
		await seed(ForumReactionModel, [{ threadId: thread, userId: user }]);
		await seed(EmoteModel, [{ name: "a" }, { name: "b" }]);
		await seed(CouponClaimModel, [{ userId: user }]);
		await seed(StoreItemModel, [
			{ name: "x", quality: "Common" },
			{ name: "y", quality: "Titanium" },
		]);
		await seed(InventoryItemModel, [{ quantity: 3 }, { quantity: 2 }]);
		await seed(ServerPlaytimeModel, [
			{ blu: 3600, red: 7200, spectator: 0, steamId: "1", total: 10_800 },
		]);
		await seed(ServerDisconnectModel, [
			{ createdAt: ago(1000), sessionTime: 60, steamId: "1" },
			{ createdAt: ago(2000), sessionTime: 60, steamId: "1" },
			{ createdAt: ago(3000), sessionTime: 60, steamId: "2" },
		]);
		await seed(ServerConnectModel, [
			{ createdAt: ago(1000), ip: "sg:1", steamId: "1" },
		]);

		const { overview: o, servers, games } = await computeStatistics();
		// 12.34 + 10.00 SGD + (900 gems / 900) × 0.83; USD is reported apart.
		expect(o.others.donationsReceived).toBe(23.17);
		expect(o.donations).toEqual({
			currency: "SGD",
			otherCurrencies: [{ amount: 5, amountCents: 500, currency: "USD" }],
		});
		expect(o.others.refinedCashedOut).toBe(2);
		expect(o.others.gemsExchangeOrders).toBe(5);
		expect(o.others.couponsClaimed).toBe(1);
		expect(o.website.emotes).toBe(2);
		expect(o.events.breakTheSafeAttempts).toBe(7);
		expect(o.activity).toEqual({
			comments: 1,
			likes: 1,
			posts: 1,
			subscribed: 0,
		});
		expect(o.forums).toEqual({
			comments: 1,
			reactions: 1,
			subscribed: 0,
			threads: 1,
		});
		expect(o.general).toMatchObject({
			hoursBlu: 1,
			hoursPlayed: 3,
			hoursRed: 2,
			itemsAvailable: 1,
			itemsInCirculation: 5,
		});
		expect(o.players.played?.["24h"]).toBe(2);
		expect(servers.all[0]).toMatchObject({ ip: "sg:1", sessions: 1 });
		// A range or bucket key may be absent (noUncheckedIndexedAccess).
		const day: Partial<Record<string, SeriesPoint[]>> | undefined =
			games["24h"];
		const byHour = day?.byHour ?? [];
		expect(byHour.reduce((n, p) => n + (p.values.sessions ?? 0), 0)).toBe(1);
	});

	test("servers staff switched off are left out of every server table", async () => {
		await seed(GameServerModel, [
			{ address: "on:1", countryId: "SG" }, // imported row, no enabled field
			{ address: "on:2", countryId: "DE", enabled: true },
			{ address: "off:1", countryId: "US", enabled: false },
		]);
		const ips = ["on:1", "on:2", "off:1", "gone:1"];
		await seed(
			ServerConnectModel,
			ips.map((ip) => ({ createdAt: ago(1000), ip, server: ip, steamId: "1" }))
		);
		await seed(
			ServerDisconnectModel,
			ips.map((ip) => ({
				createdAt: ago(1000),
				ip,
				server: ip,
				sessionTime: 60,
				steamId: "1",
			}))
		);
		const { servers } = await computeStatistics();
		const sorted = (rows: { ip: string }[]) => rows.map((r) => r.ip).sort();
		const shown = ["gone:1", "on:1", "on:2"];
		expect(sorted(servers.table)).toEqual(shown);
		expect(sorted(servers.all)).toEqual(shown);
		expect(sorted(servers.month)).toEqual(shown);
	});

	test("a server that got another name has the new one in every table", async () => {
		const ip = "on:1";
		const gone = "gone:1";
		const { _id } = await GameServerModel.create({
			address: ip,
			alias: "MvM",
			countryId: "HK",
			region: "HK",
		});
		await seedLive(_id, { hostname: "titan.tf MY | MvM" });
		const days = 86_400_000;
		const rows = [
			{ createdAt: ago(3 * days), ip, server: "titan.tf HK | MvM" },
			{ createdAt: ago(2 * days), ip: gone, server: "titan.tf EU | Old" },
			{ createdAt: ago(days), ip: gone, server: "titan.tf EU | New" },
			// It could not read its own name yet: an address is no name.
			{ createdAt: ago(days / 2), ip: gone, server: gone },
		].map((row) => ({ ...row, steamId: "1" }));
		await seed(ServerConnectModel, rows);
		await seed(
			ServerDisconnectModel,
			rows.map((row) => ({ ...row, sessionTime: 60 }))
		);
		const { servers } = await computeStatistics();
		const names = { [gone]: "titan.tf EU | New", [ip]: "titan.tf MY | MvM" };
		const usage = (list: { ip: string; server: string }[]) =>
			Object.fromEntries(list.map((row) => [row.ip, row.server]));
		expect(usage(servers.month)).toEqual(names);
		expect(usage(servers.all)).toEqual(names);
		expect(
			Object.fromEntries(servers.table.map((row) => [row.ip, row.name]))
		).toEqual(names);
	});

	test("mass-disconnect clusters carry ISO timestamps", async () => {
		const base = Date.now() - 60_000;
		await seed(ServerDisconnectModel, [
			{
				createdAt: new Date(base),
				ip: "a",
				map: "m",
				reason: MASS_DISCONNECT_REASON,
				server: "S",
				sessionTime: 60,
				steamId: "1",
			},
			{
				createdAt: new Date(base + 5000),
				ip: "a",
				map: "m",
				reason: MASS_DISCONNECT_REASON,
				server: "S",
				sessionTime: 60,
				steamId: "2",
			},
			{
				createdAt: new Date(base + 6000),
				ip: "a",
				map: "m",
				reason: "Kicked",
				server: "S",
				sessionTime: 60,
				steamId: "3",
			},
		]);
		const clusters = await disconnectClusters();
		expect(clusters).toHaveLength(1);
		expect(clusters[0]?.leader.at).toBe(new Date(base).toISOString());
		expect(clusters[0]?.members.map((m) => m.gap)).toEqual([5]);
	});
});

describe("statistics over time", () => {
	/** A Monday and the Tuesday after it, long before every window but "all". */
	const OLD_ROWS = [
		"2024-01-01T05:10:00Z",
		"2024-01-01T23:59:59Z",
		"2024-01-02T05:50:00Z",
	].map((at) => ({ createdAt: new Date(at), steamId: "1" }));
	const point = (
		key: string,
		label: string,
		values: Record<string, number>
	) => ({
		key,
		label,
		values,
	});

	/** Every hour with 0 of `name`, but for the ones given. */
	const hours = (name: string, counts: Record<string, number>) =>
		Array.from({ length: 24 }, (_, hour) => {
			const key = `${String(hour).padStart(2, "0")}:00`;
			return point(key, key, { [name]: counts[key] ?? 0 });
		});
	/** Monday to Sunday with 0 of each name, but for the days given first. */
	const weekdays = (none: Record<string, number>, ...by: (typeof none)[]) => {
		const week = "Monday Tuesday Wednesday Thursday Friday Saturday Sunday";
		return week
			.split(" ")
			.map((label, i) => point(String(i + 1), label, { ...none, ...by[i] }));
	};

	test("chat lines and sessions of all time by every hour and weekday (#6473)", async () => {
		await seed(ChatMessageModel, OLD_ROWS);
		await seed(ServerConnectModel, OLD_ROWS);
		await seed(ServerDisconnectModel, [{ ...OLD_ROWS[0], sessionTime: 5400 }]);
		const [lines, sessions] = [await chat(), await gamesPlayed()];
		expect(lines.all).toEqual({
			byHour: hours("messages", { "05:00": 2, "23:00": 1 }),
			byWeekday: weekdays({ messages: 0 }, { messages: 2 }, { messages: 1 }),
		});
		expect(lines["1M"]).toEqual({ byHour: [], byWeekday: [] });
		expect(sessions.all).toEqual({
			byHour: hours("sessions", { "05:00": 2, "23:00": 1 }),
			byWeekday: weekdays(
				{ playtimeHours: 0, sessions: 0 },
				{ playtimeHours: 1.5, sessions: 2 },
				{ sessions: 1 }
			),
		});
	});

	test("charts by day have whole days only, not the one that runs now", async () => {
		const DAY = 86_400_000;
		const today = Math.floor(Date.now() / DAY) * DAY;
		const midnight = (back: number) => new Date(today - back * DAY);
		const day = (back: number) => midnight(back).toISOString().slice(0, 10);
		const days = [8, 7, 1, 0].map(midnight);
		const rows = days.map((createdAt) => ({ createdAt, steamId: "1" }));
		await seed(ChatMessageModel, rows);
		await seed(ServerConnectModel, rows);
		await seed(
			ServerDisconnectModel,
			rows.map((row) => ({ ...row, sessionTime: 3600 }))
		);
		await seed(
			ServerStatModel,
			days.map((date) => ({ bots: 0, date, ip: "all", map: "-", players: 3 }))
		);
		const keys = (points?: SeriesPoint[]) => points?.map(({ key }) => key);
		const week = [day(7), day(1)];
		const everyDay = [7, 6, 5, 4, 3, 2, 1].map(day);
		expect(keys((await chat())["1w"]?.byDay)).toEqual(everyDay);
		const games = (await gamesPlayed())["1w"]?.byDay;
		expect(keys(games)).toEqual(everyDay);
		expect(games?.[1]?.values).toEqual({ playtimeHours: 0, sessions: 0 });
		expect(games?.[6]?.values).toEqual({ playtimeHours: 1, sessions: 1 });
		const counts = await players();
		expect(keys(counts.windows["1w"]?.byDay)).toEqual(week);
		expect(keys(counts.daily)).toEqual([day(8), ...week]);
	});

	test("player counts of the long windows are averages of their own hours", async () => {
		const HOUR = 3_600_000;
		/** 05:00 UTC, `days` ago. */
		const at = (days: number) =>
			new Date(
				Math.floor(Date.now() / (24 * HOUR) - days) * 24 * HOUR + 5 * HOUR
			);
		const hour = (days: number, h: number, b: number, n: number) => ({
			botsMax: b,
			botsSum: b,
			hour: at(days),
			humansMax: h,
			humansPosSum: h,
			humansSum: h,
			ip: "all",
			map: "-",
			n,
			playersMax: h + b,
			playersSum: h + b,
		});
		await seed(ServerStatHourModel, [
			hour(60, 10, 2, 2),
			hour(100, 41, 4, 2),
			hour(200, 100, 0, 1),
			hour(500, 7, 1, 1),
			{ ...hour(60, 999, 0, 1), ip: "1.2.3.4:27015" },
		]);
		const { daily, windows } = await players();
		const five = (bots: number, humans: number) => [
			point("05:00", "05:00", { bots, players: humans }),
		];
		expect(windows["3M"]?.byHour).toEqual(five(1, 5));
		expect(windows["6M"]?.byHour).toEqual(five(1.5, 12.75));
		expect(windows["1y"]?.byHour).toEqual(five(1.2, 30.2));
		expect(windows["1M"]).toEqual({ byHour: [], byWeekday: [] });
		const names = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday";
		const weekday = at(60).getUTCDay();
		expect(windows["3M"]?.byWeekday).toEqual([
			point(String(weekday || 7), names.split(" ")[weekday] ?? "", {
				bots: 1,
				players: 5,
			}),
		]);
		expect(daily.map(({ values }) => values.players)).toEqual([7, 100, 41, 10]);
	});
});

describe("statistics snapshot", () => {
	test("concurrent first loads create exactly one snapshot", async () => {
		await makeProfile({
			country: "Germany",
			score: 30_000,
			stats: { kills: 3 },
		});
		await makeProfile({ country: "SG", score: 1000 });
		const results = await Promise.all(
			Array.from({ length: 8 }, () => getStatisticsSnapshot())
		);
		expect(
			await StatisticsSnapshotModel.countDocuments({ key: STATISTICS_KEY })
		).toBe(1);
		expect(new Set(results.map((r) => r.generatedAt.getTime())).size).toBe(1);
		expect(results[0]?.data.overview.general).toMatchObject({
			communityLevel: 25,
			countries: 2,
			kills: 3,
			players: 2,
			xp: 31_000,
		});
		expect(results[0]?.data.chat?.["24h"]?.byHour).toEqual([]);
	});

	test("concurrent refreshes share one computation", async () => {
		await makeProfile({ score: 1 });
		const [a, b] = await Promise.all([
			refreshStatisticsOnce(),
			refreshStatisticsOnce(),
		]);
		expect(a).toBe(b);
		const c = await refreshStatisticsOnce();
		expect(c.generatedAt.getTime()).toBeGreaterThanOrEqual(
			a.generatedAt.getTime()
		);
		expect(c).not.toBe(a);
	});
});
