import { describe, expect, test } from "bun:test";
import type { ServerRotation } from "@hype/contracts/server-rotation";

import {
	filterRotation,
	groupHas,
	mapHref,
	mapOptions,
	mapTimeLabel,
	prettyMap,
} from "./rotation-model";

const rotation: ServerRotation = {
	groups: [
		{ maps: ["cp_orange_x3", "koth_harvest_final"], name: "Classics" },
		{ maps: ["pl_upward", "workshop/pl_frontier.ugc123"], name: "Payload" },
	],
	name: "Multi-Mod pool",
	serverId: "s1",
};

describe("prettyMap", () => {
	test("drops the mode, the version and the workshop parts", () => {
		expect(prettyMap("cp_orange_transport_alpha3")).toBe("Orange Transport");
		expect(prettyMap("workshop/pl_frontier_final.ugc123")).toBe("Frontier");
		expect(prettyMap("itemtest")).toBe("Itemtest");
	});
	test("a Workshop map known only by its id says so", () => {
		expect(prettyMap("workshop_3239201271")).toBe("Workshop map 3239201271");
		expect(prettyMap("workshop/3239201271")).toBe("Workshop map 3239201271");
	});
	test("a running Workshop map links to the page of its name", () => {
		expect(String(mapHref("workshop/pl_frontier.ugc123"))).toBe(
			"/maps/pl_frontier"
		);
		expect(String(mapHref("SlideRace"))).toBe("/maps/SlideRace");
	});
});

// By file name, "cp_degrootkeep" came before "mvm_bigrock".
test("maps to pick from go by the name shown, not by the file", () => {
	const maps = ["cp_zebra", "koth_mango", "mvm_apple"];
	expect(mapOptions(maps)).toEqual([
		{ label: "Apple", value: "mvm_apple" },
		{ label: "Mango", value: "koth_mango" },
		{ label: "Zebra", value: "cp_zebra" },
	]);
});

describe("mapTimeLabel", () => {
	const now = Date.parse("2026-12-18T12:00:00Z");
	test("minutes, then hours and minutes", () => {
		expect(mapTimeLabel("2026-12-18T11:59:40Z", now)).toBe("under a minute");
		expect(mapTimeLabel("2026-12-18T11:48:00Z", now)).toBe("12 min");
		expect(mapTimeLabel("2026-12-18T11:00:00Z", now)).toBe("1 h");
		expect(mapTimeLabel("2026-12-18T09:55:00Z", now)).toBe("2 h 5 min");
	});
	test("nothing without a usable start", () => {
		expect(mapTimeLabel(null, now)).toBe("");
		expect(mapTimeLabel("not a date", now)).toBe("");
		expect(mapTimeLabel("2026-12-18T12:30:00Z", now)).toBe("");
	});
});

describe("filterRotation", () => {
	test("a group name keeps the whole group", () => {
		expect(filterRotation(rotation, "payload")).toEqual([rotation.groups[1]]);
	});
	test("a map keeps only matching maps", () => {
		expect(filterRotation(rotation, "Frontier")).toEqual([
			{ maps: ["workshop/pl_frontier.ugc123"], name: "Payload" },
		]);
		expect(filterRotation(rotation, "nothing like it")).toEqual([]);
		expect(filterRotation(rotation, "  ")).toBe(rotation.groups);
	});
	test("groupHas ignores case", () => {
		expect(groupHas(rotation.groups[0], "CP_ORANGE_X3")).toBe(true);
		expect(groupHas(rotation.groups[0], null)).toBe(false);
		expect(
			groupHas(rotation.groups[0], "workshop/koth_harvest_final.ugc9")
		).toBe(true);
	});
});
