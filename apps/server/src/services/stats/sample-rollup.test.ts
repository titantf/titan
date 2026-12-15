// bun test apps/server/src/services/stats/sample-rollup.test.ts
// Downsampling of the player-count samples: hourly rollups, the raw keep
// period, the pages reading both tiers, and the event logs that are never
// compressed (joins and leaves are profile history).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	ChatMessageModel,
	GameServerModel,
	NotificationModel,
	ServerConnectModel,
	ServerDisconnectModel,
	ServerPlaytimeModel,
	ServerStatDailyModel,
	ServerStatHourModel,
	ServerStatModel,
} from "@hype/db";

import { loadPlayNumbers } from "../maps/detail-play";
import {
	clearServerStatsCache,
	getServerStats,
	rollupServerStats,
} from "../servers/stats";
import {
	COMPRESSED_COLLECTION,
	NEVER_COMPRESSED,
	rollupSampleHours,
	runSampleCompression,
} from "./sample-rollup";
import { DAY_MS, HOUR_MS, hourStart, RAW_SAMPLE_DAYS } from "./samples";
import { raiseServerStatSample } from "./server-stat";
import { players } from "./statistics-series";
import { ObjectId, seed, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const NOW = new Date();
/** UTC midnight `days` ago. */
const dayAgo = (days: number) =>
	new Date(Math.floor((NOW.getTime() - days * DAY_MS) / DAY_MS) * DAY_MS);
const at = (base: Date, h: number, m = 0) =>
	new Date(base.getTime() + h * HOUR_MS + m * 60_000);

const OLD = dayAgo(50);
const RECENT = dayAgo(2);
const IP = "1.2.3.4:27015";
const MAP = "pl_upward";

interface Row {
	bots: number;
	date: Date;
	ip: string;
	map: string;
	players: number;
}
const row = (date: Date, count: number, bots = 0, ip = IP, map = MAP): Row => ({
	bots,
	date,
	ip,
	map,
	players: count,
});

/** Samples on one server, its "all" rows, an old day and a recent day. */
async function seedSamples() {
	const rows: Row[] = [];
	for (const base of [OLD, RECENT]) {
		rows.push(
			row(at(base, 10, 0), 12, 2),
			row(at(base, 10, 5), 20, 4),
			row(at(base, 10, 10), 3, 5, IP, "cp_dustbowl"),
			row(at(base, 11, 0), 7, 0),
			row(at(base, 10, 0), 30, 9, "all", "-"),
			row(at(base, 10, 5), 18, 2, "all", "-"),
			row(at(base, 11, 0), 25, 1, "all", "-")
		);
	}
	await seed(ServerStatModel, rows);
}

/** Old event logs: none of them may change. */
async function seedEventLogs() {
	const old = new Date(NOW.getTime() - 900 * DAY_MS);
	const steamId = "76561198000000001";
	await seed(ServerConnectModel, [
		{ createdAt: old, ip: IP, map: MAP, steamId },
	]);
	await seed(ServerDisconnectModel, [
		{ createdAt: old, ip: IP, sessionTime: 600, steamId },
	]);
	await seed(ChatMessageModel, [{ createdAt: old, message: "gg", steamId }]);
	await seed(NotificationModel, [{ createdAt: old, userId: new ObjectId() }]);
	await seed(ServerPlaytimeModel, [{ steamId, total: 600 }]);
}

const eventCounts = () =>
	Promise.all(
		[
			ServerConnectModel,
			ServerDisconnectModel,
			ChatMessageModel,
			NotificationModel,
			ServerPlaytimeModel,
		].map((m) => m.collection.countDocuments())
	);

describe("hourly rollup", () => {
	test("one row per address, hour and map with counts, sums and maxima", async () => {
		await seedSamples();
		const written = await rollupSampleHours(OLD, at(OLD, 24));
		expect(written).toBe(5);
		const h10 = await ServerStatHourModel.findOne({
			hour: at(OLD, 10),
			ip: IP,
			map: MAP,
		}).lean();
		expect(h10).toMatchObject({
			botsMax: 4,
			botsSum: 6,
			humansMax: 16,
			humansPosSum: 26,
			humansSum: 26,
			n: 2,
			playersMax: 20,
			playersSum: 32,
		});
		// Bots above players: the raw difference is kept, the positive part is 0.
		const dust = await ServerStatHourModel.findOne({
			map: "cp_dustbowl",
		}).lean();
		expect(dust).toMatchObject({ humansMax: -2, humansPosSum: 0, n: 1 });
		// Idempotent: a re-run replaces, never adds.
		await rollupSampleHours(OLD, at(OLD, 24));
		expect(await ServerStatHourModel.countDocuments()).toBe(5);
	});
});

describe("sample compression", () => {
	test("deletes raw samples past the keep period only, after rolling them up", async () => {
		await seedSamples();
		await seedEventLogs();
		const before = await eventCounts();
		const result = await runSampleCompression({
			mode: "delete",
			now: NOW,
			pauseMs: 0,
		});
		expect(result.deleted).toBe(7);
		expect(result.mismatched).toBe(0);
		const cutoff = hourStart(NOW.getTime() - RAW_SAMPLE_DAYS * DAY_MS);
		expect(
			await ServerStatModel.countDocuments({ date: { $lt: cutoff } })
		).toBe(0);
		expect(await ServerStatModel.countDocuments()).toBe(7);
		const old = await ServerStatHourModel.aggregate<{ n: number }>([
			{ $match: { hour: { $lt: cutoff } } },
			{ $group: { _id: null, n: { $sum: "$n" } } },
		]);
		expect(old[0]?.n).toBe(7);
		// Joins, leaves, chat, notifications and play time are untouched.
		expect(await eventCounts()).toEqual(before);
	});

	test("off rolls up only; count counts and deletes nothing", async () => {
		await seedSamples();
		const off = await runSampleCompression({ mode: "off", now: NOW });
		expect(off.deleted).toBe(0);
		expect(off.rolled).toBeGreaterThan(0);
		const count = await runSampleCompression({ mode: "count", now: NOW });
		expect(count.deleted).toBe(7);
		expect(await ServerStatModel.countDocuments()).toBe(14);
	});

	test("the per-run cap stops the deleting early", async () => {
		await seedSamples();
		const result = await runSampleCompression({
			maxDeletes: 1,
			mode: "delete",
			now: NOW,
			pauseMs: 0,
		});
		// One UTC day per step: the old day goes as a whole, then the cap stops it.
		expect(result.deleted).toBe(7);
	});

	test("the pages show the same numbers before and after compression", async () => {
		await seedSamples();
		const read = async () => {
			clearServerStatsCache();
			await ServerStatDailyModel.deleteMany({});
			const stats = await getServerStats(IP, NOW.getTime());
			return {
				map: await loadPlayNumbers(MAP, NOW),
				players: await players(),
				serverAllTime: stats.allTime,
			};
		};
		const before = await read();
		expect(before.serverAllTime.length).toBe(2);
		expect(before.players.daily.length).toBe(2);
		await runSampleCompression({ mode: "delete", now: NOW, pauseMs: 0 });
		expect(
			await ServerStatModel.countDocuments({ date: { $lt: RECENT } })
		).toBe(0);
		expect(await read()).toEqual(before);
		// The daily peaks rebuild from the rollups too.
		await ServerStatDailyModel.deleteMany({});
		expect(await rollupServerStats(IP, NOW.getTime())).toBe(2);
	});

	test("a replayed sample older than the keep period is dropped", async () => {
		const serverId = new ObjectId();
		await GameServerModel.collection.insertOne({
			_id: serverId,
			address: IP,
			countryId: "DE",
		});
		const sample = { bots: 0, hostname: "x", map: MAP, players: 5 };
		await raiseServerStatSample(serverId, sample, at(OLD, 10), NOW);
		expect(await ServerStatModel.countDocuments()).toBe(0);
		await raiseServerStatSample(serverId, sample, at(RECENT, 10), NOW);
		expect(await ServerStatModel.countDocuments()).toBe(1);
	});
});

describe("what is never compressed", () => {
	test("only server_stats; join and leave history and the other event logs are exempt", () => {
		expect(COMPRESSED_COLLECTION).toBe(
			ServerStatModel.collection.collectionName
		);
		for (const model of [
			ServerConnectModel,
			ServerDisconnectModel,
			ChatMessageModel,
			NotificationModel,
			ServerPlaytimeModel,
		]) {
			expect(NEVER_COMPRESSED).toContain(
				model.collection.collectionName as (typeof NEVER_COMPRESSED)[number]
			);
		}
		expect(NEVER_COMPRESSED).not.toContain(
			COMPRESSED_COLLECTION as (typeof NEVER_COMPRESSED)[number]
		);
	});

	test("the compression code deletes from ServerStatModel and nothing else", () => {
		const source = readFileSync(
			join(import.meta.dir, "sample-rollup.ts"),
			"utf8"
		);
		const deletes = source.match(/\w+\.(deleteMany|deleteOne|drop)\(/g) ?? [];
		expect(deletes).toEqual(["ServerStatModel.deleteMany("]);
	});
});
