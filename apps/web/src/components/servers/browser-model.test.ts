import { describe, expect, test } from "bun:test";
import { pingPointOf } from "@/components/servers/ping-point";
import { REGION_PING_POINTS } from "@/lib/ping/regions";
import {
	bestRow,
	type Filters,
	favoriteRows,
	favoritesFirst,
	kindsPresent,
	NO_FILTERS,
	pingOutage,
	pingTargets,
	readPing,
	regionIdOf,
	toRows,
	visibleRows,
	withoutKind,
} from "./browser-model";
import { bestPing, places } from "./browser-places";

import { ids, ok, point, readings, server } from "./server-fixtures";
import { plusSeats, statusOf } from "./server-status";

const all: Filters = { ...NO_FILTERS };

describe("readPing", () => {
	test("no ping point is not the same as a failed test", () => {
		expect(readPing(null, new Map())).toEqual({ state: "none" });
		expect(readPing(point("SG"), new Map())).toEqual({ state: "measuring" });
		expect(
			readPing(point("SG"), readings({ SG: { at: 1, status: "failed" } }))
		).toEqual({ state: "failed" });
		expect(
			readPing(point("SG"), readings({ SG: { at: 1, status: "blocked" } }))
		).toEqual({ state: "blocked" });
	});

	test("the last reading stays up while a new one is timed", () => {
		const r = readPing(
			point("SG"),
			readings({
				SG: {
					last: { at: 1, jitter: 2, ms: 12, samples: 5 },
					status: "measuring",
				},
			})
		);
		expect(r).toMatchObject({ ms: 12, refreshing: true, state: "ok" });
	});

	test("a miss or two is retried behind skeleton bars, not an error (#942)", () => {
		const at = (fails: number) =>
			readPing(
				point("SG"),
				readings({ SG: { at: 1, fails, status: "failed" } })
			);
		expect(at(1)).toEqual({ state: "measuring" });
		expect(at(2)).toEqual({ state: "measuring" });
		expect(at(3)).toEqual({ state: "failed" });
		// a ping point that counts as down stays down while it is retried
		expect(
			readPing(point("SG"), readings({ SG: { fails: 3, status: "measuring" } }))
		).toEqual({ state: "failed" });
	});

	test("a silent ping point keeps its last good reading (#942)", () => {
		const last = { at: 1, jitter: 2, ms: 31, samples: 5 };
		expect(
			readPing(
				point("SG"),
				readings({ SG: { at: 9, fails: 4, last, status: "failed" } })
			)
		).toMatchObject({ missed: true, ms: 31, refreshing: false, state: "ok" });
		expect(
			readPing(
				point("SG"),
				readings({ SG: { fails: 1, last, status: "measuring" } })
			)
		).toMatchObject({ missed: true, ms: 31, refreshing: true, state: "ok" });
		expect(readPing(point("SG"), readings({ SG: ok(31) }))).not.toHaveProperty(
			"missed"
		);
	});
});

describe("pingOutage (#942)", () => {
	const two = [server(1), server(2, { code: "DE", region: "EU" })];

	test("no server with a number: the list says why once", () => {
		const blocked = { at: 1, status: "blocked" } as const;
		const failed = { at: 1, status: "failed" } as const;
		expect(
			pingOutage(toRows(two, readings({ DE: blocked, SG: blocked })))
		).toBe("blocked");
		expect(pingOutage(toRows(two, readings({ DE: failed, SG: failed })))).toBe(
			"failed"
		);
	});

	test("one number, one server still timing, or a single server: rows speak", () => {
		const failed = { at: 1, status: "failed" } as const;
		expect(pingOutage(toRows(two, readings({ DE: failed, SG: ok(9) })))).toBe(
			null
		);
		expect(pingOutage(toRows(two, readings({ DE: failed })))).toBe(null);
		expect(pingOutage(toRows([server(1)], readings({ SG: failed })))).toBe(
			null
		);
	});
});

describe("launcher pings (#942)", () => {
	test("the launcher's number wins; no reply falls back to the browser", () => {
		const [one, two, three] = [server(1), server(2), server(3)];
		const list = [one, two, three];
		const launcher = {
			at: 5,
			servers: { [one.address]: 31, [two.address]: null },
		};
		const rows = toRows(list, readings({ SG: ok(70) }), launcher);
		expect(rows[0]?.ping).toEqual({
			at: 5,
			grade: "great",
			jitter: 0,
			launcher: true,
			ms: 31,
			refreshing: false,
			state: "ok",
		});
		expect(rows[1]?.ping).toMatchObject({ ms: 70, state: "ok" });
		expect(rows[1]?.ping).not.toHaveProperty("launcher");
		expect(rows[2]?.ping).toMatchObject({ ms: 70, state: "ok" });
		expect(toRows(list, readings({ SG: ok(70) }))[0]?.ping).toMatchObject({
			ms: 70,
		});
	});
});

describe("pingTargets", () => {
	test("servers on one machine share one ping point", () => {
		expect(
			pingTargets([
				server(1),
				server(2),
				server(3, { code: "DE" }),
				server(4, { pingUrl: "http://plain.example/", region: "BR" }),
				server(5, { pingUrl: "", region: "BR" }),
			])
		).toEqual([point("SG"), point("DE")]);
	});
});

describe("region ping points (#942)", () => {
	const hk = REGION_PING_POINTS.HK;

	test("a server with no ping point of its own is timed to its region", () => {
		expect(pingPointOf(server(1, { pingUrl: "", region: "HK" }))).toEqual({
			regionPlace: hk.place,
			target: hk.target,
		});
		expect(
			pingTargets([
				server(1, { pingUrl: "", region: "HK" }),
				server(2, { pingUrl: "", region: "HK" }),
			])
		).toEqual([hk.target]);
	});

	test("its own ping point wins, and no region point means none", () => {
		expect(pingPointOf(server(1, { region: "HK" }))).toEqual({
			target: point("SG"),
		});
		expect(pingPointOf(server(2, { pingUrl: "", region: "BR" }))).toBeNull();
	});

	test("a region reading says where it was timed to", () => {
		const { target } = hk;
		const reading = {
			at: 1,
			jitter: 0,
			ms: 40,
			samples: 5,
			status: "ok",
		} as const;
		const rows = toRows(
			[server(1, { pingUrl: "", region: "HK" })],
			new Map([[target, reading]])
		);
		expect(rows[0]?.ping).toMatchObject({
			ms: 40,
			regionPlace: hk.place,
			state: "ok",
		});
		expect(readPing(target, new Map(), hk.place)).toEqual({
			regionPlace: hk.place,
			state: "measuring",
		});
	});
});

describe("order", () => {
	const list = [
		server(1, { code: "DE", people: 20 }),
		server(2, { people: 1 }),
		server(3, { people: 18 }),
		server(4, { people: 24, slots: 24 }),
		server(5, { people: 0 }),
		server(6, { offline: true }),
		server(7, { locked: true, people: 10 }),
	];
	const rows = toRows(list, readings({ DE: ok(180), SG: ok(9) }));

	test("best for you: a game with room, good ping, most people", () => {
		// 3 (9 ms, 18 on) beats 2 (9 ms, 1 on) beats 1 (180 ms, 20 on); a
		// locked server is after the open ones, then empty, full, offline.
		expect(ids(visibleRows(rows, all))).toEqual([
			"3",
			"2",
			"1",
			"7",
			"5",
			"4",
			"6",
		]);
	});

	test("lowest ping and most players keep offline servers last", () => {
		expect(ids(visibleRows(rows, { ...all, sort: "ping" })).at(-1)).toBe("6");
		expect(ids(visibleRows(rows, { ...all, sort: "ping" }))[0]).toBe("4");
		expect(
			ids(visibleRows(rows, { ...all, sort: "players" })).slice(0, 2)
		).toEqual(["4", "1"]);
	});

	test("with no ping at all the order still works: people first", () => {
		const blind = toRows(
			list.map((s) => ({ ...s, pingUrl: "" })),
			new Map()
		);
		expect(ids(visibleRows(blind, all)).slice(0, 3)).toEqual(["1", "3", "2"]);
	});

	test("Join the best server never opens a full, locked or offline one", () => {
		expect(bestRow(rows)?.server.id).toBe("3");
		const closed = rows.filter((r) => ["4", "6", "7"].includes(r.server.id));
		expect(bestRow(closed)).toBeNull();
	});

	test("only Titan+ seats left: after a server with room, before a full one (#1479)", () => {
		const kept = toRows(
			[
				server(1, { people: 24 }),
				server(2, { people: 22, reserved: 2 }),
				server(3, { people: 0, reserved: 2 }),
				server(4, { people: 21, reserved: 2 }),
			],
			new Map()
		);
		expect(kept.map(plusSeats)).toEqual([0, 2, 0, 0]);
		expect(ids(visibleRows(kept, all))).toEqual(["4", "3", "2", "1"]);
		expect(kept[1] && statusOf(kept[1])).toMatchObject({
			label: "Titan+ seats left",
			open: 2,
		});
	});
});

describe("filters", () => {
	const list = [
		server(1, { featured: true, name: "Dodgeball", people: 12 }),
		server(2, {
			code: "DE",
			name: "Deathrun",
			people: 0,
			region: "EU",
			tags: ["new"],
		}),
		server(3, {
			code: "FI",
			name: "Prop Hunt",
			people: 24,
			region: "EU",
			slots: 24,
		}),
		server(4, {
			dailyRaid: true,
			name: "Machine Attacks",
			people: 3,
			tags: ["machineattacks"],
		}),
	];
	const rows = toRows(list, new Map());

	test("search reads the gamemode, the map and the place", () => {
		expect(ids(visibleRows(rows, { ...all, query: "dodge" }))).toEqual(["1"]);
		expect(ids(visibleRows(rows, { ...all, query: "germany" }))).toEqual(["2"]);
		expect(visibleRows(rows, { ...all, query: "dustbowl" })).toHaveLength(4);
		expect(visibleRows(rows, { ...all, query: "nothing here" })).toHaveLength(
			0
		);
	});

	test("region, place and the two switches", () => {
		expect(ids(visibleRows(rows, { ...all, region: "EU" })).sort()).toEqual([
			"2",
			"3",
		]);
		expect(ids(visibleRows(rows, { ...all, place: "FI" }))).toEqual(["3"]);
		expect(ids(visibleRows(rows, { ...all, hasPlayers: true })).sort()).toEqual(
			["1", "3", "4"]
		);
		expect(ids(visibleRows(rows, { ...all, hasRoom: true })).sort()).toEqual([
			"1",
			"2",
			"4",
		]);
	});

	test("kind tabs count what the other filters leave", () => {
		const base = withoutKind(rows, { ...all, region: "SEA" });
		expect(kindsPresent(base).map((k) => [k.key, k.count])).toEqual([
			["featured", 1],
			["dailyraid", 1],
			["machineattacks", 1],
		]);
		expect(ids(visibleRows(rows, { ...all, kind: "new" }))).toEqual(["2"]);
	});

	test("the picked kind keeps its tab without a server (#4454)", () => {
		const base = withoutKind(rows, { ...all, region: "SEA" });
		const kinds = kindsPresent(base, "new").map((k) => [k.key, k.count]);
		expect(kinds).toContainEqual(["new", 0]);
		expect(kindsPresent(base, "featured")).toEqual(kindsPresent(base));
	});

	test("the idle server has its own tab", () => {
		const idle = toRows(
			[server(1, { map: "achievement_engineer", tags: ["idle"] })],
			new Map()
		);
		expect(kindsPresent(idle)).toEqual([
			{ count: 1, key: "idle", label: "Idle" },
		]);
	});

	test("the URL's region slug maps to the region servers carry", () => {
		expect(regionIdOf("asia")).toBe("SEA");
		expect(regionIdOf("eu")).toBe("EU");
		expect(regionIdOf("")).toBe("");
		expect(regionIdOf("dev")).toBe("");
	});
});

describe("favourites", () => {
	const list = [
		server(1, { name: "Alpha", people: 20 }),
		server(2, { name: "Bravo", people: 1 }),
		server(3, { name: "Charlie", people: 0 }),
		server(4, { name: "Delta", offline: true }),
		server(5, { featured: true, name: "Echo", people: 5 }),
	];
	const rows = toRows(list, readings({ SG: ok(9) }));
	const fav = (...ns: number[]) =>
		new Set(ns.map((n) => String(n).padStart(24, "0")));

	test("in the Best order favourites go first, each part in that order", () => {
		expect(ids(visibleRows(rows, all))).toEqual(["1", "5", "2", "3", "4"]);
		expect(ids(visibleRows(rows, all, fav(3, 2)))).toEqual([
			"2",
			"3",
			"1",
			"5",
			"4",
		]);
	});

	test("Most players, Ping and Name sort the whole list, favourites or not (#1168)", () => {
		expect(ids(visibleRows(rows, { ...all, sort: "name" }, fav(5, 3)))).toEqual(
			["1", "2", "3", "5", "4"]
		);
		expect(
			ids(visibleRows(rows, { ...all, sort: "players" }, fav(2))).slice(0, 2)
		).toEqual(["1", "5"]);
		for (const sort of ["name", "players", "ping"] as const) {
			expect(visibleRows(rows, { ...all, sort }, fav(2, 3, 4))).toEqual(
				visibleRows(rows, { ...all, sort })
			);
		}
	});

	test("a favourite that is down still goes after every server that is up", () => {
		expect(ids(visibleRows(rows, all, fav(4, 3)))).toEqual([
			"3",
			"1",
			"5",
			"2",
			"4",
		]);
	});

	test("no favourites keeps the order as it was", () => {
		expect(visibleRows(rows, all, new Set())).toEqual(visibleRows(rows, all));
	});

	test("the Favourites filter keeps only them, with the other filters", () => {
		const on = { ...all, favorites: true };
		expect(ids(visibleRows(rows, on, fav(1, 4)))).toEqual(["1", "4"]);
		expect(visibleRows(rows, on, new Set())).toEqual([]);
		expect(
			ids(visibleRows(rows, { ...on, hasPlayers: true }, fav(1, 3)))
		).toEqual(["1"]);
		expect(
			ids(visibleRows(rows, { ...on, kind: "featured" }, fav(1, 5)))
		).toEqual(["5"]);
		// Off, the ids only order the list.
		expect(visibleRows(rows, all, fav(1))).toHaveLength(5);
	});

	test("the filter's count reads the other filters, kind included", () => {
		const ids2 = fav(1, 3, 5);
		expect(ids(favoriteRows(rows, all, ids2))).toEqual(["1", "5", "3"]);
		expect(ids(favoriteRows(rows, { ...all, query: "echo" }, ids2))).toEqual([
			"5",
		]);
		expect(ids(favoriteRows(rows, { ...all, kind: "featured" }, ids2))).toEqual(
			["5"]
		);
	});

	test("the kind tabs count every server while Favourites is off", () => {
		expect(withoutKind(rows, all, fav(1))).toHaveLength(5);
		expect(withoutKind(rows, { ...all, favorites: true }, fav(1))).toHaveLength(
			1
		);
	});

	test("favoritesFirst leaves the order alone without favourites", () => {
		const compare = (a: { humans: number }, b: { humans: number }) =>
			b.humans - a.humans;
		expect(favoritesFirst(compare, new Set())).toBe(compare);
	});
});

describe("places and regions", () => {
	const rows = toRows(
		[
			server(1, { people: 10 }),
			server(2, { connecting: 2, people: 5 }),
			server(3, { code: "DE", people: 7, region: "EU" }),
			server(4, { code: "FI", people: 1, region: "EU" }),
			server(5, { code: "ZZ", people: 9 }),
		],
		readings({ DE: ok(176), FI: { at: 1, status: "failed" }, SG: ok(9) })
	);

	test("one pin per place, nearest first; unknown codes get no pin", () => {
		const pins = places(rows);
		expect(pins.map((p) => p.code)).toEqual(["SG", "DE", "FI"]);
		expect(pins[0]).toMatchObject({ players: 17, servers: 2, slots: 48 });
		expect(pins[0]?.ping).toMatchObject({ ms: 9, state: "ok" });
	});

	test("a region reads as its best place", () => {
		const eu = rows.filter((r) => r.server.region === "EU");
		expect(bestPing(eu)).toMatchObject({ ms: 176, state: "ok" });
		expect(bestPing(rows)).toMatchObject({ ms: 9 });
		expect(bestPing([])).toEqual({ state: "none" });
	});
});
