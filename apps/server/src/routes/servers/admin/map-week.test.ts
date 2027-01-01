// The map of the week (titantf/titan#377): the pick stays the same all week,
// staff's choice wins, and a pool gets the map once and is as before after it.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { StaffMapWeek } from "@hype/contracts/staff-map-week";
import { DAY_MS, utcWeek } from "@hype/contracts/utc-day";

import {
	buildApp,
	connect,
	db,
	disconnect,
	freshData,
	logMessages,
	send,
} from "./maps-commands.testing";

const {
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	MapWeekModel,
	NewMapModel,
	RconCommandModel,
} = db;
const { clearCache } = await import("../../../services/stats/cache");
const { MAP_LIST_CACHE } = await import("../../../services/maps/list");
const { ROTATIONS_CACHE } = await import("../../../services/servers/rotations");
const { updateLive } = await import(
	"../../../services/servers/live-state/store"
);
const { listsMap } = await import("../../../services/servers/map-week/files");
const { nextPick } = await import("../../../services/servers/map-week/pick");
const { getMapWeek } = await import(
	"../../../services/servers/map-week/public"
);
const { runMapWeek } = await import("../../../services/servers/map-week/run");

const NOW = new Date();
const WEEK = utcWeek(NOW);
const NEXT = new Date(NOW.getTime() + 7 * DAY_MS);
const NEXT_WEEK = utcWeek(NEXT);
const LIBRARY = ["koth_first_b1", "koth_second_b2", "pl_third_rc3"];

const admin = buildApp("admin");

const put = async (path: string, body: unknown) => {
	const res = await send(admin, "PUT", `/admin/map-week/${path}`, body);
	return {
		body: (await res.json()) as StaffMapWeek & {
			error?: { code: string; message: string };
		},
		status: res.status,
	};
};

const poolMaps = async (id: unknown) =>
	(await MapPoolModel.findById(id).lean())?.maps.map((entry) => entry.map);

async function online(serverId: Parameters<typeof updateLive>[0]) {
	await updateLive(serverId, (live) => {
		live.plugin.at = new Date();
		return live;
	});
}

/** A koth pool with one server that plays it and is online. */
async function kothPool() {
	const server = await GameServerModel.create({
		address: "203.0.113.7:27015",
		alias: "Titan Koth",
		region: "EU",
	});
	const pool = await MapPoolModel.create({
		description: "",
		maps: [
			{ group: "Koth", map: "koth_harvest_final", offMissions: [] },
			{ group: "Koth", map: "koth_viaduct", offMissions: [] },
		],
		name: "Koth",
	});
	await MapPoolServerModel.create({ poolId: pool._id, serverId: server._id });
	await online(server._id);
	return { pool, server };
}

/** Adds a map as the page Maps does; the site's map list is read again. */
async function addToLibrary(map: string) {
	await NewMapModel.create({ addedAt: NOW, map, thumbnailUrl: "" });
	clearCache(MAP_LIST_CACHE);
}

/** Answers the question about the map's file, as a game server does. */
const answer = (response: string) =>
	RconCommandModel.updateMany({ response: null }, { $set: { response } });

beforeAll(connect, 60_000);
afterAll(disconnect);
beforeEach(async () => {
	await freshData();
	await NewMapModel.create(
		LIBRARY.map((map) => ({ addedAt: NOW, map, thumbnailUrl: "" }))
	);
	clearCache(MAP_LIST_CACHE);
	clearCache(ROTATIONS_CACHE);
});

describe("the pick", () => {
	test("goes through the list, then starts with the oldest one again", () => {
		expect(nextPick(LIBRARY, new Map())).toBe("koth_first_b1");
		expect(nextPick(LIBRARY, new Map([["koth_first_b1", "2026-12-14"]]))).toBe(
			"koth_second_b2"
		);
		expect(
			nextPick(
				LIBRARY,
				new Map([
					["koth_first_b1", "2026-12-14"],
					["koth_second_b2", "2026-11-30"],
					["pl_third_rc3", "2026-12-07"],
				])
			)
		).toBe("koth_second_b2");
		expect(nextPick([], new Map())).toBeNull();
	});

	test("stays the same all week, also when the list changes", async () => {
		await put("list", { maps: LIBRARY });
		expect((await runMapWeek(NOW)).map).toBe("koth_first_b1");
		await put("list", { maps: ["pl_third_rc3"] });
		expect((await runMapWeek(NOW)).map).toBe("koth_first_b1");
		expect((await getMapWeek(NOW)).map?.name).toBe("koth_first_b1");
		expect((await runMapWeek(NEXT)).map).toBe("pl_third_rc3");
	});

	test("shows the new version of a map that was updated in its week", async () => {
		await put("list", { maps: LIBRARY });
		await runMapWeek(NOW);
		await NewMapModel.create({
			addedAt: NOW,
			map: "koth_first_b2",
			thumbnailUrl: "",
		});
		clearCache(MAP_LIST_CACHE);
		expect((await getMapWeek(NOW)).map?.name).toBe("koth_first_b2");
		expect((await runMapWeek(NOW)).map).toBe("koth_first_b1");
	});

	test("staff's choice wins, for this week and a coming one", async () => {
		await put("list", { maps: LIBRARY });
		await runMapWeek(NOW);
		await put(`weeks/${WEEK}`, { map: "PL_third_rc3" });
		await put(`weeks/${NEXT_WEEK}`, { map: "koth_second_b2" });
		expect((await runMapWeek(NOW)).map).toBe("pl_third_rc3");
		expect((await runMapWeek(NEXT)).map).toBe("koth_second_b2");
		expect((await logMessages()).join("\n")).toContain(
			`set the map of the week of ${WEEK} to pl_third_rc3 (was koth_first_b1)`
		);
	});

	test("a week goes back to the list, one that is over cannot change", async () => {
		await put("list", { maps: LIBRARY });
		await put(`weeks/${NEXT_WEEK}`, { map: "koth_second_b2" });
		const { body } = await put(`weeks/${NEXT_WEEK}`, { map: null });
		expect(body.choices).toEqual([]);
		const old = utcWeek(new Date(NOW.getTime() - 7 * DAY_MS));
		expect((await put(`weeks/${old}`, { map: LIBRARY[0] })).status).toBe(400);
	});

	test("a pick from an old page is refused", async () => {
		const [first = "", second = ""] = LIBRARY;
		const pick = (map: string | null, was: string | null) =>
			put(`weeks/${NEXT_WEEK}`, { map, was });
		expect((await pick(first, null)).status).toBe(200);
		// The second admin still sees no map for that week.
		const late = await pick(second, null);
		expect(late.status).toBe(409);
		expect(JSON.stringify(late.body)).toContain("MAP_WEEK_CHANGED");
		expect((await pick(null, second)).status).toBe(409);
		expect(await logMessages()).toHaveLength(1);
		// The same pick twice changes nothing, so it is no clash.
		expect((await pick(first, null)).status).toBe(200);
		expect((await pick(second, first)).status).toBe(200);
	});

	test("a save from an old list is refused, whatever the order", async () => {
		const [first = "", second = "", third = ""] = LIBRARY;
		const mine = { maps: [first, second], was: [] };
		expect((await put("list", mine)).status).toBe(200);
		// The second admin still has the empty list on the page.
		const late = await put("list", { maps: [third], was: [] });
		expect(late.status).toBe(409);
		expect(late.body.error?.code).toBe("MAP_WEEK_LIST_CHANGED");
		// The weeks go through it in order, so another order is another list.
		const turned = await put("list", { maps: [third], was: [second, first] });
		expect(turned.status).toBe(409);
		expect(await logMessages()).toHaveLength(1);

		const next = await put("list", { maps: [third], was: [first, second] });
		expect(next.status).toBe(200);
		expect(next.body.list).toEqual([third]);
	});

	test("an updated map is no new map, and an old list plays the new version", async () => {
		await put("list", { maps: ["koth_first_b1", "pl_third_rc3"] });
		expect((await runMapWeek(NOW)).map).toBe("koth_first_b1");
		await addToLibrary("koth_first_b2");
		expect((await runMapWeek(NEXT)).map).toBe("pl_third_rc3");
		const third = new Date(NEXT.getTime() + 7 * DAY_MS);
		expect((await runMapWeek(third)).map).toBe("koth_first_b2");
	});

	test("a map that was deleted after it was picked gives its week to another", async () => {
		await put("list", { maps: LIBRARY });
		await put(`weeks/${WEEK}`, { map: "pl_third_rc3" });
		await NewMapModel.deleteOne({ map: "pl_third_rc3" });
		clearCache(MAP_LIST_CACHE);
		expect((await runMapWeek(NOW)).map).toBe("koth_first_b1");
		expect((await getMapWeek(NOW)).map?.name).toBe("koth_first_b1");
		expect((await logMessages()).at(-1)).toContain(
			"pl_third_rc3 is not in the map library any more"
		);
		// Its new version, when there is one, before any other map.
		await NewMapModel.deleteOne({ map: "koth_first_b1" });
		await addToLibrary("koth_first_b2");
		expect((await runMapWeek(NOW)).map).toBe("koth_first_b2");
	});

	test("takes a map that was added a moment ago", async () => {
		// The map list of the site is read, and kept for a minute.
		await getMapWeek(NOW);
		await put("list", { maps: LIBRARY });
		await runMapWeek(NOW);
		await NewMapModel.create({
			addedAt: NOW,
			map: "koth_fourth_b1",
			thumbnailUrl: "",
		});
		const { body, status } = await put(`weeks/${WEEK}`, {
			map: "koth_fourth_b1",
		});
		expect(status).toBe(200);
		expect(body.choices[0]?.map).toBe("koth_fourth_b1");
		// The job reads the library too, so it leaves the pick alone.
		expect((await runMapWeek(NOW)).map).toBe("koth_fourth_b1");
	});

	test("refuses a map the library does not know", async () => {
		const { body, status } = await put("list", { maps: ["koth_nobody"] });
		expect(status).toBe(400);
		expect(body.error?.message).toContain("koth_nobody");
	});
});

describe("the map pools", () => {
	test("stay as they are while the switch is off", async () => {
		const { pool } = await kothPool();
		await put(`weeks/${WEEK}`, { map: "koth_first_b1" });
		await runMapWeek(NOW);
		expect(await RconCommandModel.countDocuments()).toBe(0);
		expect(await poolMaps(pool._id)).toHaveLength(2);
	});

	test("get the map once, and are as before after the week", async () => {
		const { pool } = await kothPool();
		const before = (await MapPoolModel.findById(pool._id).lean())?.maps;
		await put("list", { maps: ["koth_first_b1", "pl_third_rc3"] });
		await put("live", { live: true });
		// The server is asked first; nothing changes until it answers.
		await runMapWeek(NOW);
		expect(await poolMaps(pool._id)).toHaveLength(2);
		const asked = await RconCommandModel.find().lean();
		expect(asked.map(({ command }) => command)).toEqual(["maps koth_first_b1"]);
		await answer("PENDING:   (fs) koth_first_b1.bsp");
		expect((await runMapWeek(NOW)).added).toBe(1);
		expect((await runMapWeek(NOW)).added).toBe(0);
		expect(await poolMaps(pool._id)).toEqual([
			"koth_harvest_final",
			"koth_viaduct",
			"koth_first_b1",
		]);
		// pl_third_rc3 is next, and a koth pool does not take it.
		await runMapWeek(NEXT);
		expect((await MapPoolModel.findById(pool._id).lean())?.maps).toEqual(
			before
		);
		const row = await MapWeekModel.findById(WEEK).lean();
		expect(row?.pools.map(({ state }) => state)).toEqual(["removed"]);
	});

	test("a server without the file keeps the map out, and staff see it", async () => {
		const { pool } = await kothPool();
		await put(`weeks/${WEEK}`, { map: "koth_first_b1" });
		await put("live", { live: true });
		await runMapWeek(NOW);
		await answer("No maps found");
		await runMapWeek(NOW);
		expect(await poolMaps(pool._id)).toHaveLength(2);
		const res = await send(buildApp("mod"), "GET", "/admin/map-week");
		const { pools } = (await res.json()) as StaffMapWeek;
		expect(pools.map(({ message, state }) => ({ message, state }))).toEqual([
			{ message: "No map file on: Titan Koth.", state: "skipped" },
		]);
	});

	test("a pool that had the map keeps it", async () => {
		const { pool } = await kothPool();
		await NewMapModel.create({
			addedAt: NOW,
			map: "koth_viaduct",
			thumbnailUrl: "",
		});
		clearCache(MAP_LIST_CACHE);
		await put(`weeks/${WEEK}`, { map: "koth_viaduct" });
		await put("live", { live: true });
		await runMapWeek(NOW);
		await put("live", { live: false });
		await runMapWeek(NOW);
		expect(await poolMaps(pool._id)).toEqual([
			"koth_harvest_final",
			"koth_viaduct",
		]);
	});

	test("a pool that has it as a Workshop map by id has it already", async () => {
		const { pool } = await kothPool();
		const maps = [
			{ group: "Koth", map: "workshop_460499484", offMissions: [] },
		];
		await MapPoolModel.updateOne({ _id: pool._id }, { $set: { maps } });
		await addToLibrary("koth_arctic");
		await put(`weeks/${WEEK}`, { map: "koth_arctic" });
		await put("live", { live: true });
		await runMapWeek(NOW);
		expect(await RconCommandModel.countDocuments()).toBe(0);
		expect(await poolMaps(pool._id)).toEqual(["workshop_460499484"]);
		const row = await MapWeekModel.findById(WEEK).lean();
		expect(row?.pools.map(({ state }) => state)).toEqual(["had"]);
	});

	test("taken out by staff: it stays out, and the page says so", async () => {
		const { pool } = await kothPool();
		await put(`weeks/${WEEK}`, { map: "koth_first_b1" });
		await put("live", { live: true });
		await runMapWeek(NOW);
		await answer("PENDING:   (fs) koth_first_b1.bsp");
		expect((await runMapWeek(NOW)).added).toBe(1);
		await MapPoolModel.updateOne(
			{ _id: pool._id },
			{ $inc: { revision: 1 }, $pull: { maps: { map: "koth_first_b1" } } }
		);
		expect((await runMapWeek(NOW)).added).toBe(0);
		expect((await runMapWeek(NOW)).added).toBe(0);
		expect(await poolMaps(pool._id)).toHaveLength(2);
		const res = await send(buildApp("mod"), "GET", "/admin/map-week");
		const { pools } = (await res.json()) as StaffMapWeek;
		expect(pools.map(({ message, state }) => ({ message, state }))).toEqual([
			{
				message: "Staff took it out or moved it, so the pool stays as it is.",
				state: "had",
			},
		]);
	});

	test("switched off: only our entry comes out, edits of staff stay", async () => {
		const { pool } = await kothPool();
		await put(`weeks/${WEEK}`, { map: "koth_first_b1" });
		await put("live", { live: true });
		await runMapWeek(NOW);
		await answer("PENDING:   (fs) koth_first_b1.bsp");
		await runMapWeek(NOW);
		await MapPoolModel.updateOne(
			{ _id: pool._id },
			{
				$inc: { revision: 1 },
				$push: {
					maps: { group: "Koth", map: "koth_lakeside_final", offMissions: [] },
				},
			}
		);
		await put("live", { live: false });
		await runMapWeek(NOW);
		expect(await poolMaps(pool._id)).toEqual([
			"koth_harvest_final",
			"koth_viaduct",
			"koth_lakeside_final",
		]);
	});
});

test("an answer counts only for exactly this map", () => {
	const text =
		"PENDING:   (fs) koth_first_b10.bsp\nPENDING:   (fs) maps/CP_a.bsp";
	expect(listsMap(text, "cp_a")).toBe(true);
	expect(listsMap(text, "koth_first_b1")).toBe(false);
});
