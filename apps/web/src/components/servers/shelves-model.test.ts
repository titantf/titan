import { describe, expect, test } from "bun:test";

import { toRows } from "./browser-model";
import { ids, ok, readings, server } from "./server-fixtures";
import { statusOf } from "./server-status";
import {
	jumpBackIn,
	lobbyShelves,
	modeGroups,
	SHELF_MAX,
} from "./shelves-model";

const keys = (shelves: { key: string }[]) => shelves.map((s) => s.key);
const shelf = (shelves: ReturnType<typeof lobbyShelves>, key: string) =>
	ids(shelves.find((s) => s.key === key)?.rows ?? []);

describe("card status", () => {
	const one = (over: Parameters<typeof server>[1]) => {
		const [row] = toRows([server(1, over)], new Map());
		if (!row) {
			throw new Error("no row");
		}
		return statusOf(row);
	};

	test("every state has a word", () => {
		expect(one({ offline: true })).toMatchObject({
			kind: "down",
			label: "Restarting or down",
		});
		expect(one({ locked: true, people: 3 })).toMatchObject({ kind: "locked" });
		expect(one({ people: 24 })).toMatchObject({ kind: "full", label: "Full" });
		expect(one({ people: 22 })).toMatchObject({
			kind: "almostFull",
			label: "2 seats left",
			open: 2,
		});
		expect(one({ people: 23 })).toMatchObject({ label: "1 seat left" });
		expect(one({ people: 3, seeding: true })).toMatchObject({
			kind: "seeding",
			label: "2 more to start",
		});
		expect(
			one({ map: "mvm_coaltown", people: 1, seeding: true })
		).toMatchObject({ label: "2 more to start" });
		expect(one({ people: 8 })).toMatchObject({ kind: "live", label: "Live" });
		expect(one({})).toMatchObject({ kind: "empty", open: 24 });
	});

	test("people still joining count toward full", () => {
		expect(one({ connecting: 2, people: 22 })).toMatchObject({ kind: "full" });
	});
});

describe("shelves", () => {
	const list = [
		server(1, { map: "koth_harvest", people: 14 }),
		server(2, { map: "koth_viaduct", people: 20 }),
		server(3, { map: "tfdb_spacebox", people: 2, seeding: true }),
		server(4, { map: "tfdb_hall", people: 4, seeding: true }),
		server(5, { map: "pl_upward" }),
		server(6, { map: "pl_badwater", offline: true }),
		server(7, { locked: true, map: "koth_lakeside" }),
		server(8, { code: "DE", map: "pl_borneo" }),
	];
	const rows = toRows(list, readings({ DE: ok(180), SG: ok(12) }));
	const shelves = lobbyShelves(rows, { favorites: ["6", "1"].map(sid) });

	function sid(n: string) {
		return n.padStart(24, "0");
	}

	test("shelves in page order, each only when it has servers", () => {
		expect(keys(shelves)).toEqual([
			"jump",
			"popular",
			"almostFull",
			"seeding",
			"mode-koth",
			"mode-dodgeball",
			"mode-payload",
			"close",
			"quiet",
		]);
		const bare = lobbyShelves(toRows([server(1)], new Map()));
		expect(keys(bare)).toEqual(["quiet"]);
	});

	test("jump back in: where you play, then favourites, down ones last", () => {
		expect(shelf(shelves, "jump")).toEqual(["1", "6"]);
		expect(ids(jumpBackIn(rows, [sid("6"), sid("1")], sid("3")))).toEqual([
			"3",
			"1",
			"6",
		]);
		expect(ids(jumpBackIn(rows, [sid("404")], null))).toEqual([]);
	});

	test("popular: most people first; almost full: fewest seats left first", () => {
		expect(shelf(shelves, "popular")).toEqual(["2", "1", "4", "3"]);
		expect(shelf(shelves, "almostFull")).toEqual(["2"]);
	});

	test("needs players: closest to starting first, never an empty one", () => {
		expect(shelf(shelves, "seeding")).toEqual(["4", "3"]);
	});

	test("close to you: lowest ping, only servers you can join", () => {
		expect(shelf(shelves, "close")[0]).not.toBe("8");
		expect(shelf(shelves, "close")).not.toContain("7");
		expect(shelf(shelves, "close").at(-1)).toBe("8");
	});

	test("quiet: up and empty, not locked", () => {
		expect(shelf(shelves, "quiet")).toEqual(["5", "8"]);
	});

	test("no close shelf before a ping is measured", () => {
		const unmeasured = lobbyShelves(toRows(list, new Map()));
		expect(keys(unmeasured)).not.toContain("close");
	});

	test("a shelf stops at SHELF_MAX cards", () => {
		const many = toRows(
			Array.from({ length: 20 }, (_, i) => server(i + 1, { people: 1 })),
			new Map()
		);
		const popular = lobbyShelves(many).find((s) => s.key === "popular");
		expect(popular?.rows).toHaveLength(SHELF_MAX);
	});
});

describe("mode shelves", () => {
	test("busiest mode first; one mode alone gets no shelf", () => {
		const rows = toRows(
			[
				server(1, { map: "koth_harvest", people: 3 }),
				server(2, { map: "tfdb_spacebox", people: 9 }),
			],
			new Map()
		);
		expect(modeGroups(rows).map((g) => g.key)).toEqual(["dodgeball", "koth"]);
		const single = lobbyShelves(
			toRows([server(1, { map: "koth_a" })], new Map())
		);
		expect(keys(single).some((k) => k.startsWith("mode-"))).toBe(false);
	});

	test("Mann vs. Machine gets a shelf only when people play it", () => {
		const empty = toRows(
			[server(1, { map: "mvm_coaltown" }), server(2, { map: "koth_a" })],
			new Map()
		);
		expect(modeGroups(empty).map((g) => g.key)).toEqual(["koth"]);
		const played = toRows(
			[server(1, { map: "mvm_coaltown", people: 2 }), server(2)],
			new Map()
		);
		expect(modeGroups(played).map((g) => g.key)).toContain("mvm");
	});
});
