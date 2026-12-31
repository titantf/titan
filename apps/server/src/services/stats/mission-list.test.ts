// The list of MvM missions (#4160): every filter, every order, both ways to page
// it, and what a player has on it.
//   cd apps/server && bun test src/services/stats/mission-list.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import { shownTier } from "@hype/contracts/mission-difficulty";
import type { MissionListItem } from "@hype/contracts/mission-list";
import {
	NovusMissionCompletionModel,
	NovusStarRewardModel,
	NovusStarTimesModel,
} from "@hype/db";

import { seedLive } from "../servers/live-state/testing";
import { clearCache } from "./cache";
import { missionBook } from "./mission-book";
import {
	MISSION_LIST_MAPS,
	MISSION_LIST_ROWS,
	type MissionsWanted,
	missionList,
} from "./mission-list";
import { missionRecords } from "./mission-records";
import {
	ADA,
	BOB,
	CAT,
	MINUTE,
	saveRun,
	server,
} from "./mission-runs.fixtures";
import { ago, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const COAL = "mvm_coaltown";
const DECOY = "mvm_decoy";
const AMBUSH = "mvm_decoy_adv_ambush";

/** Three missions with runs: two of Decoy's and Coal Town's own. */
async function saveRuns() {
	await saveRun({ completedAt: ago(9 * MINUTE), stars: 2, time: 500 }, [
		{ steamId: BOB },
	]);
	await saveRun({ completedAt: ago(8 * MINUTE), stars: 4, time: 300 }, [
		{ steamId: CAT },
	]);
	await saveRun({ completedAt: ago(7 * MINUTE), stars: 3, time: 400 }, [
		{ steamId: ADA },
	]);
	await saveRun({
		completedAt: ago(2 * MINUTE),
		map: DECOY,
		stars: 5,
		time: 900,
	});
	await saveRun({
		completedAt: ago(5 * MINUTE),
		map: DECOY,
		popfile: AMBUSH,
		time: 200,
		x1000: true,
	});
}

async function read(wanted: MissionsWanted = {}, steamId?: string) {
	clearCache();
	return await missionList(wanted, steamId);
}

const one = (wanted: MissionsWanted = {}, steamId?: string) =>
	read({ group: "none", ...wanted }, steamId);

const ids = (items: readonly MissionListItem[]) => items.map(({ id }) => id);

/** The missions with a record, in the order asked for. */
const timed = async (wanted: MissionsWanted, steamId?: string) =>
	ids((await one({ records: "with", ...wanted }, steamId)).items);

const itemOf = async (id: string, wanted?: MissionsWanted, steamId?: string) =>
	(await one({ q: id, ...wanted }, steamId)).items.find(
		(item) => item.id === id
	);

describe("the record of a mission", () => {
	beforeEach(saveRuns);

	test("the fastest run with its date, the most stars and all runs", async () => {
		const item = await itemOf(COAL);
		expect(item).toMatchObject({
			id: COAL,
			map: COAL,
			record: { extended: false, seconds: 300, stars: 4, x1000: false },
			runs: 3,
		});
		expect(item).not.toHaveProperty("mine");
		const [run] = await NovusMissionCompletionModel.find({ time: 300 }).lean();
		expect(item?.record?.at).toBe(run?.completedAt?.toISOString() ?? "");
	});

	test("of two as fast, the first one set it", async () => {
		await saveRun({ completedAt: ago(20 * MINUTE), time: 300 });
		await saveRun({ completedAt: ago(MINUTE), time: 300 });
		const at = Date.parse((await itemOf(COAL))?.record?.at ?? "");
		expect(Date.now() - at).toBeGreaterThan(19 * MINUTE);
	});

	test("with a mode: its record and its runs only", async () => {
		await saveRun({ time: 100, x1000: true });
		expect(await itemOf(COAL, { mode: "x1000" })).toMatchObject({
			record: { seconds: 100, x1000: true },
			runs: 1,
		});
		expect(await itemOf(COAL)).toMatchObject({
			record: { seconds: 300, x1000: false },
			runs: 4,
		});
	});

	test("the numbers are the ones of the records", async () => {
		const records = await missionRecords();
		const { items } = await one({ records: "with" });
		expect(items.length).toBe(3);
		for (const { id, record, runs } of items) {
			const mission = records.get(id);
			expect(runs).toBe(mission?.runs ?? 0);
			expect(record?.seconds).toBe(
				mission?.bestSeconds ?? mission?.x1000BestSeconds ?? 0
			);
		}
	});
});

describe("filters", () => {
	beforeEach(saveRuns);

	test("the words are in the names of the mission or its map", async () => {
		const { items } = await one({ q: "coal town" });
		expect(ids(items)).toContain(COAL);
		expect(items.every(({ map }) => map.includes("coal"))).toBe(true);
		expect((await one({ q: "nothing-like-this" })).total).toBe(0);
		expect((await one({ q: "-" })).total).toBe(0);
	});

	test("map, in any case", async () => {
		const { items, total } = await one({ map: "MVM_Decoy" });
		expect(total).toBeGreaterThan(1);
		expect(items.every(({ map }) => map === DECOY)).toBe(true);
	});

	test("difficulty, waves and mode", async () => {
		const coal = await itemOf(COAL);
		const tier = coal ? shownTier(coal) : "normal";
		expect(
			(await one({ tier })).items.every((item) => shownTier(item) === tier)
		).toBe(true);
		const waves = coal?.waves ?? 0;
		const same = await one({ waves });
		expect(same.total).toBeGreaterThan(0);
		expect(same.items.every((item) => item.waves === waves)).toBe(true);
		expect(ids((await one({ mode: "x1000" })).items)).toEqual([AMBUSH]);
	});

	test("with a time, and without one yet", async () => {
		const all = await one();
		const having = await one({ records: "with" });
		const missing = await one({ records: "without" });
		expect(having.total).toBe(3);
		expect(having.total + missing.total).toBe(all.total);
		expect(missing.items.every(({ record }) => !record)).toBe(true);
	});

	test("each choice says how many it shows", async () => {
		const { facets } = await one({ map: DECOY });
		for (const { count, value } of facets.records) {
			// biome-ignore lint/performance/noAwaitInLoops: one read at a time
			const { total } = await one({
				map: DECOY,
				records: value as "with" | "without",
			});
			expect(total).toBe(count);
		}
		// Its own choice does not narrow a filter down.
		expect(facets.map.length).toBeGreaterThan(1);
		expect(facets.yours).toEqual([]);
	});

	test("what a server has on now, with a free place", async () => {
		const open = await server({ address: "127.0.0.1:27015", enabled: true });
		const full = await server({ address: "127.0.0.1:27016", enabled: true });
		await seedLive(open._id, {
			map: DECOY,
			mission: "adv_ambush",
			players: 3,
			slots: 10,
		});
		await seedLive(full._id, {
			map: COAL,
			mission: COAL,
			players: 10,
			slots: 10,
		});
		expect(ids((await one({ live: true })).items)).toEqual([AMBUSH]);
	});

	test("a server whose last place somebody is connecting to is full", async () => {
		const { _id } = await server({ address: "127.0.0.1:27015", enabled: true });
		const state = { map: DECOY, mission: "adv_ambush", players: 9, slots: 10 };
		await seedLive(_id, state, ago(1000));
		expect(ids((await one({ live: true })).items)).toEqual([AMBUSH]);
		await seedLive(_id, { ...state, connecting: 1 });
		expect(ids((await one({ live: true })).items)).toEqual([]);
	});
});

describe("orders", () => {
	beforeEach(saveRuns);

	test("runs, newest record, best time and name", async () => {
		expect((await timed({}))[0]).toBe(COAL);
		expect(await timed({ sort: "newest" })).toEqual([DECOY, AMBUSH, COAL]);
		expect(await timed({ sort: "time" })).toEqual([AMBUSH, COAL, DECOY]);
		const { items } = await one({ records: "with", sort: "name" });
		const names = items.map(({ name }) => name);
		expect(names).toEqual(names.toSorted((a, b) => a.localeCompare(b)));
	});

	test("the fewest waves and the easiest first, unknown last", async () => {
		const waves = (await one({ sort: "waves" })).items.map(
			(item) => item.waves ?? Number.POSITIVE_INFINITY
		);
		expect(waves).toEqual(waves.toSorted((a, b) => a - b));
		const [first] = (await one({ sort: "tier" })).items;
		expect(first && shownTier(first)).toBe("normal");
	});

	test("a mission without a time is after the ones with one", async () => {
		for (const sort of ["newest", "time"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one read at a time
			const { items } = await one({ sort });
			expect(items.findIndex(({ record }) => !record)).toBe(3);
		}
	});
});

describe("pages", () => {
	beforeEach(saveRuns);

	test("by map: whole maps, each where its first mission stands", async () => {
		const { items, maps, page, pages, total } = await read({ sort: "newest" });
		expect(maps.map(({ map }) => map).slice(0, 2)).toEqual([DECOY, COAL]);
		expect(maps.length).toBe(MISSION_LIST_MAPS);
		expect([...new Set(items.map(({ map }) => map))]).toEqual(
			maps.map(({ map }) => map)
		);
		expect(maps[0]).toEqual({ chest: null, map: DECOY });
		expect([page, pages > 1, total > items.length]).toEqual([1, true, true]);
	});

	test("every mission is on one page, whatever the group", async () => {
		for (const group of ["map", "none"] as const) {
			const seen: string[] = [];
			let pages = 1;
			for (let page = 1; page <= pages; page += 1) {
				// biome-ignore lint/performance/noAwaitInLoops: page after page
				const list = await missionList({ group, page });
				({ pages } = list);
				seen.push(...ids(list.items));
				expect(list.page).toBe(page);
				if (group === "none") {
					expect(list.items.length).toBeLessThanOrEqual(MISSION_LIST_ROWS);
					expect(list.maps).toEqual([]);
				}
			}
			expect(new Set(seen).size).toBe(seen.length);
			expect(seen.length).toBe((await missionList({})).total);
		}
	});

	test("one after the last is the last", async () => {
		const { page, pages } = await one({ page: 999 });
		expect(page).toBe(pages);
	});
});

describe("with a player", () => {
	beforeEach(async () => {
		await saveRuns();
		await NovusStarRewardModel.create({
			chest: "Common",
			map: DECOY,
			mission: DECOY,
			paidAt: new Date(),
			star: 2,
			steamId: ADA,
		});
	});

	test("their stars, time and place next to the record", async () => {
		expect(await itemOf(COAL, {}, ADA)).toMatchObject({
			mine: { best: { seconds: 400 }, finished: true, rank: 2, stars: 3 },
			record: { seconds: 300 },
		});
		expect((await itemOf(DECOY, {}, ADA))?.mine).toMatchObject({
			paid: [2],
			rank: 1,
		});
		expect(await itemOf(COAL, {}, BOB)).toMatchObject({ mine: { rank: 3 } });
	});

	test("with a mode: the time and place there, the stars of all", async () => {
		await saveRun({ stars: 1, time: 50, x1000: true });
		expect((await itemOf(COAL, { mode: "x1000" }, ADA))?.mine).toMatchObject({
			best: { seconds: 50, x1000: true },
			rank: 1,
			stars: 3,
		});
		expect(
			(await itemOf(AMBUSH, { mode: "x1000" }, BOB))?.mine
		).toBeUndefined();
		await saveRun({ time: 60, x1000: true }, [{ steamId: CAT }]);
		const bob = (await itemOf(COAL, { mode: "x1000" }, BOB))?.mine;
		expect(bob?.finished).toBe(true);
		expect(bob).not.toHaveProperty("best");
		expect(bob).not.toHaveProperty("rank");
	});

	test("the totals and the chests are the ones of their book", async () => {
		const { book, items, maps } = await read({ map: DECOY }, ADA);
		expect(book).toEqual(await missionBook(ADA));
		const own = book?.maps.find(({ map }) => map === DECOY);
		expect(maps[0]?.chest).toEqual(own?.chest ?? null);
		expect(maps[0]?.totals?.missions.done).toBe(
			items.filter(({ extra, mine }) => !extra && mine?.finished).length
		);
	});

	test("what is left for them", async () => {
		const { totals } = await missionBook(ADA);
		const { missions } = totals;
		const count = async (yours: NonNullable<MissionsWanted["yours"]>) =>
			(await one({ yours }, ADA)).total;
		expect(await count("unfinished")).toBe(missions.of - missions.done);
		expect(await count("stars")).toBe(
			totals.fiveStars.of - totals.fiveStars.done
		);
		expect(await count("chests")).toBe(missions.of);
		expect(await count("complete")).toBe(0);
	});

	test("their most stars and their best place first", async () => {
		const [stars] = await timed({ sort: "stars" }, ADA);
		expect(stars).toBe(DECOY);
		const ranks = (await one({ sort: "rank" }, ADA)).items.map(
			({ mine }) => mine?.rank
		);
		expect(ranks.slice(0, 3)).toEqual([1, 1, 2]);
		expect(ranks[3]).toBeUndefined();
	});

	test("the closest next star first, without a time last", async () => {
		await saveRun({ map: DECOY, popfile: AMBUSH, stars: 2, time: 210 });
		const times = { clears: 50, day: "2026-01-01", teamSize: 1, x1000: false };
		// 4 stars on Coal Town are 20 seconds away, 3 on Ambush 10.
		await NovusStarTimesModel.create([
			{ ...times, map: COAL, popfile: "", times: [300, 380, 500, 600] },
			{ ...times, map: DECOY, popfile: AMBUSH, times: [100, 150, 200, 300] },
		]);
		expect(await timed({ sort: "next" }, ADA)).toEqual([AMBUSH, COAL, DECOY]);
	});

	test("without a player their filter says nothing", async () => {
		expect((await one({ yours: "complete" })).total).toBe((await one()).total);
	});
});
