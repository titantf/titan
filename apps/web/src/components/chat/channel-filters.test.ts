import { describe, expect, test } from "bun:test";
import { channel } from "@/components/chat/chat-test-fixtures";
import {
	filterChannels,
	filterCounts,
	inFilter,
	matchesChannel,
	pickerOrder,
} from "./channel-filters";

const global = channel({
	countryId: "",
	id: "global",
	kind: "global",
	map: "",
	name: "Global",
	players: 30,
	slots: 96,
});
const busy = channel({ id: "a:1", name: "Busy", players: 20 });
const fuller = channel({ id: "b:1", name: "Fuller", players: 23 });
const connecting = channel({ connecting: 2, id: "c:1", name: "Waking" });
const empty = channel({ id: "d:1", name: "Quiet" });
const dead = channel({
	id: "e:1",
	joinable: false,
	map: "",
	name: "",
	online: false,
	slots: 0,
});
const list = [global, empty, busy, dead, connecting, fuller];

describe("list filter", () => {
	test("All keeps every channel, unavailable ones too", () => {
		expect(filterChannels(list, "all")).toEqual(list);
	});

	test("Has players counts players and the ones still connecting", () => {
		expect(filterChannels(list, "players").map((c) => c.id)).toEqual([
			"global",
			"a:1",
			"c:1",
			"b:1",
		]);
	});

	test("Empty is open servers with nobody on them", () => {
		expect(filterChannels(list, "empty").map((c) => c.id)).toEqual(["d:1"]);
	});

	test("an unavailable server is only under All", () => {
		expect(inFilter(dead, "all")).toBe(true);
		expect(inFilter(dead, "players")).toBe(false);
		expect(inFilter(dead, "empty")).toBe(false);
	});

	test("counts match what each filter shows", () => {
		const counts = filterCounts(list);
		expect(counts).toEqual({ all: 6, empty: 1, players: 4 });
		for (const id of ["all", "players", "empty"] as const) {
			expect(filterChannels(list, id)).toHaveLength(counts[id]);
		}
	});

	test("an empty list counts zero everywhere", () => {
		expect(filterCounts([])).toEqual({ all: 0, empty: 0, players: 0 });
	});
});

describe("dropdown order", () => {
	test("Global first, then servers with players fullest first, then the rest; offline left out", () => {
		expect(pickerOrder(list).map((c) => c.id)).toEqual([
			"global",
			"b:1",
			"a:1",
			"c:1",
			"d:1",
		]);
	});

	test("Global stays first even when nobody plays", () => {
		const quietGlobal = { ...global, players: 0 };
		expect(pickerOrder([busy, quietGlobal])[0]?.id).toBe("global");
	});

	test("does not reorder the input", () => {
		const copy = [...list];
		pickerOrder(list);
		expect(list).toEqual(copy);
	});
});

describe("dropdown search", () => {
	test("matches name, map or country, ignoring case and spaces around", () => {
		expect(matchesChannel(busy, "  bUsY ")).toBe(true);
		expect(matchesChannel(busy, "upward")).toBe(true);
		expect(matchesChannel(busy, "sg")).toBe(true);
		expect(matchesChannel(busy, "badwater")).toBe(false);
		const plaza = { ...busy, map: "restless_plaza_b2" };
		expect(matchesChannel(plaza, "restless plaza")).toBe(true);
	});

	test("an empty query matches everything", () => {
		expect(matchesChannel(dead, "")).toBe(true);
	});
});
