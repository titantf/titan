// The old site's network-wide player counts into the hourly rollups: only
// the "all" rows, only hours before hype's own samples, once, and undone
// exactly. Runs on the test database only; never on prod.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/stats/legacy-player-counts.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import { mongoose, ServerStatHourModel, ServerStatModel } from "@hype/db";

import {
	importLegacyPlayerCounts,
	LEGACY_PLAYER_COUNTS_SOURCE,
	LEGACY_STAT_HOURS,
	undoLegacyPlayerCounts,
} from "./legacy-player-counts";
import { rollupSampleHours } from "./sample-rollup";
import { HOUR_MS } from "./samples";
import { players } from "./statistics-series";
import { seed, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const H10 = new Date("2021-09-03T10:00:00.000Z");
const H11 = new Date("2021-09-03T11:00:00.000Z");
/** hype's first own sample. */
const OWN = new Date("2025-11-05T12:00:00.000Z");

const archive = () => mongoose.connection.collection(LEGACY_STAT_HOURS);

/** One archive document (packages/migrate, src/server-stat/hours.ts), as far as it is read. */
const bucket = (
	hour: Date | null,
	ip: string,
	p: (number | null)[],
	b: (number | null)[]
) => ({ b, hour, ip, n: p.length, p });

const REPORT = {
	alreadyImported: 0,
	created: 2,
	first: H10,
	last: H11,
	newer: 1,
	read: 4,
	samples: 5,
};

const rows = () =>
	ServerStatHourModel.collection.find({}).sort({ hour: 1 }).toArray();

beforeEach(async () => {
	await archive().deleteMany({});
	await archive().insertMany([
		// one hour on two pages of legacy ids, spelled both ways
		bucket(H10, "all", [30, 18], [9, 2]),
		bucket(H10, "All", [3, null], [5, null]),
		bucket(H11, "all", [25], [1]),
		// hype has this hour itself
		bucket(OWN, "all", [99], [0]),
		// one server's rows, and a row without a date: not read
		bucket(H10, "1.2.3.4:27015", [12], [0]),
		bucket(null, "all", [50], [0]),
	]);
	await seed(ServerStatModel, [
		{ bots: 1, date: OWN, ip: "all", map: "-", players: 8 },
	]);
});

describe("importLegacyPlayerCounts", () => {
	test("a dry run counts like a real run and writes nothing", async () => {
		expect(await importLegacyPlayerCounts({ dryRun: true })).toEqual({
			...REPORT,
			dryRun: true,
		});
		expect(await rows()).toEqual([]);
		expect(await importLegacyPlayerCounts()).toEqual({
			...REPORT,
			dryRun: false,
		});
	});

	test("one row per hour with counts, sums and maxima", async () => {
		await importLegacyPlayerCounts();
		const got = await rows();
		expect(got).toHaveLength(2);
		expect(got[0]).toMatchObject({
			botsMax: 9,
			botsSum: 16,
			hour: H10,
			humansMax: 21,
			humansPosSum: 37,
			humansSum: 35,
			importSource: LEGACY_PLAYER_COUNTS_SOURCE,
			ip: "all",
			map: "-",
			n: 4,
			playersMax: 30,
			playersSum: 51,
		});
	});

	test("samples from 3 May 2022, 07:18 on hold people only: the bots are not taken off", async () => {
		const switched = new Date("2022-05-03T07:00:00.000Z");
		const later = new Date("2023-04-11T18:00:00.000Z");
		await archive().deleteMany({});
		await archive().insertMany([
			{ ...bucket(switched, "all", [49, 21], [23, 4]), t: [1031, 1096] },
			{ ...bucket(later, "all", [7, 0], [38, 39]), t: [10, 70] },
		]);
		await importLegacyPlayerCounts();
		const [first, second] = await rows();
		expect(first).toMatchObject({
			botsSum: 27,
			humansMax: 26,
			humansPosSum: 47,
			humansSum: 47,
			n: 2,
			playersMax: 49,
			playersSum: 74,
		});
		expect(second).toMatchObject({
			botsMax: 39,
			botsSum: 77,
			humansMax: 7,
			humansPosSum: 7,
			humansSum: 7,
			playersMax: 45,
			playersSum: 84,
		});
	});

	test("the all-time chart starts with the old days; hype's own days stay", async () => {
		const own = {
			key: "2025-11-05",
			label: "2025-11-05",
			values: { bots: 1, players: 7 },
		};
		expect((await players()).daily).toEqual([own]);
		await importLegacyPlayerCounts();
		expect((await players()).daily).toEqual([
			{
				key: "2021-09-03",
				label: "2021-09-03",
				values: { bots: 9, players: 24 },
			},
			own,
		]);
	});

	test("a second run changes nothing, also once hype's hours are rolled up", async () => {
		await importLegacyPlayerCounts();
		await rollupSampleHours(OWN, new Date(OWN.getTime() + HOUR_MS));
		await ServerStatModel.deleteMany({});
		const before = await rows();
		expect(before).toHaveLength(3);
		expect(await importLegacyPlayerCounts()).toEqual({
			...REPORT,
			alreadyImported: 2,
			created: 0,
			dryRun: false,
			samples: 0,
		});
		expect(await rows()).toEqual(before);
	});
});

describe("undoLegacyPlayerCounts", () => {
	test("deletes the imported hours and nothing else", async () => {
		await rollupSampleHours(OWN, new Date(OWN.getTime() + HOUR_MS));
		const own = await rows();
		await importLegacyPlayerCounts();
		expect(await undoLegacyPlayerCounts({ dryRun: true })).toEqual({
			deleted: 2,
			dryRun: true,
		});
		expect(await rows()).toHaveLength(3);
		expect(await undoLegacyPlayerCounts()).toEqual({
			deleted: 2,
			dryRun: false,
		});
		expect(await rows()).toEqual(own);
		expect(await undoLegacyPlayerCounts()).toMatchObject({ deleted: 0 });
	});
});
