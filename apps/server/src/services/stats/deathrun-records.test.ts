// The Deathrun records of the site (#4164): order, places, choices, search and
// private players.
//   cd apps/server && bun test src/services/stats/deathrun-records.test.ts
import { describe, expect, test } from "bun:test";
import { GameDeathrunBestModel, ProfileModel } from "@hype/db";

import { DEATHRUN_ROWS, deathrunRecords } from "./deathrun-records";
import { ADA, BOB, CAT, MINUTE, server } from "./mission-runs.fixtures";
import { assertPublicRuns } from "./runner-search";
import {
	ago,
	makeProfile,
	ObjectId,
	setupStatsDatabase,
} from "./stats.fixtures";

setupStatsDatabase();

const WOODS = "dr_woods_b5";
const BANK = "dr_bank_v3";

const best = (fields: Record<string, unknown> = {}) =>
	GameDeathrunBestModel.create({
		finishedAt: ago(MINUTE),
		finishes: 1,
		free: false,
		group: "x1000",
		map: WOODS,
		ms: 60_000,
		serverId: new ObjectId(),
		steamId: ADA,
		userId: new ObjectId(),
		...fields,
	});

const list = (wanted: Parameters<typeof deathrunRecords>[0] = {}) =>
	deathrunRecords(wanted, async () => undefined);

const timesOf = async (wanted: Parameters<typeof deathrunRecords>[0]) =>
	(await list(wanted)).items.map((row) => row.ms);

describe("the Deathrun records", () => {
	test("newest first, and the fastest first on one map", async () => {
		await best({ finishedAt: ago(3 * MINUTE), ms: 50_000 });
		await best({ finishedAt: ago(2 * MINUTE), ms: 70_000, steamId: BOB });
		await best({ finishedAt: ago(MINUTE), ms: 60_000, steamId: CAT });
		expect(await timesOf({})).toEqual([60_000, 70_000, 50_000]);
		expect(await timesOf({ map: WOODS })).toEqual([50_000, 60_000, 70_000]);
		expect(await timesOf({ map: WOODS, sort: "newest" })).toEqual([
			60_000, 70_000, 50_000,
		]);
		expect(await timesOf({ sort: "fastest" })).toEqual([
			50_000, 60_000, 70_000,
		]);
	});

	test("the place is of the map, weapons and kind of run", async () => {
		await best({ ms: 50_000 });
		await best({ ms: 60_000, steamId: BOB });
		await best({ ms: 60_000, steamId: CAT });
		await best({ free: true, ms: 70_000 });
		await best({ group: "normal", ms: 80_000 });
		const { items } = await list({ sort: "fastest" });
		expect(items.map((row) => [row.ms, row.rank, row.runs])).toEqual([
			[50_000, 1, "normal"],
			[60_000, 2, "normal"],
			[60_000, 2, "normal"],
			[70_000, 1, "free"],
			[80_000, 1, "normal"],
		]);
	});

	test("the choices", async () => {
		const home = await server({ address: "127.0.0.1:27015", alias: "Runs" });
		await best({ ms: 50_000, serverId: home._id });
		await best({ map: BANK, ms: 60_000, steamId: BOB });
		await best({ free: true, group: "x10", ms: 70_000 });
		expect(await timesOf({ map: BANK })).toEqual([60_000]);
		expect(await timesOf({ group: "x10" })).toEqual([70_000]);
		expect(await timesOf({ runs: "free" })).toEqual([70_000]);
		expect(await timesOf({ runs: "normal", sort: "fastest" })).toEqual([
			50_000, 60_000,
		]);
		expect(await timesOf({ player: BOB })).toEqual([60_000]);
		expect(await timesOf({ server: String(home._id) })).toEqual([50_000]);
		const { items, maps, servers } = await list({ server: String(home._id) });
		expect(maps).toEqual([BANK, WOODS]);
		expect(servers).toEqual([{ id: String(home._id), name: "[HK] Runs" }]);
		expect(items[0]?.server?.name).toBe("[HK] Runs");
		expect((await list({ player: BOB })).maps).toEqual([BANK]);
	});

	test("a search finds a player or a map", async () => {
		await makeProfile({ name: "Ada", steamId: ADA });
		await best({ ms: 50_000 });
		await best({ map: BANK, ms: 60_000, steamId: BOB });
		expect(await timesOf({ q: "ada" })).toEqual([50_000]);
		expect(await timesOf({ q: BOB })).toEqual([60_000]);
		expect(await timesOf({ q: "bank" })).toEqual([60_000]);
		expect(await timesOf({ q: "nobody" })).toEqual([]);
	});

	test("a private player is not found by name, nor asked for", async () => {
		await makeProfile({ name: "Ada", steamId: ADA });
		await ProfileModel.updateOne(
			{ steamId: ADA },
			{ $set: { "settings.privateProfile": true } }
		);
		await best();
		expect(await timesOf({ q: "ada" })).toEqual([]);
		await expect(assertPublicRuns(ADA)).rejects.toMatchObject({
			code: "FORBIDDEN",
		});
	});

	test("a page after the last one is the last one", async () => {
		await Promise.all(
			Array.from({ length: DEATHRUN_ROWS + 1 }, (_, index) =>
				best({
					ms: 50_000 + index,
					steamId: String(BigInt(ADA) + BigInt(index)),
				})
			)
		);
		const { items, page, pages, total } = await list({
			page: 9,
			sort: "fastest",
		});
		expect([page, pages, total]).toEqual([2, 2, DEATHRUN_ROWS + 1]);
		expect(items.map((row) => row.ms)).toEqual([50_000 + DEATHRUN_ROWS]);
	});
});
