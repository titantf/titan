import { describe, expect, test } from "bun:test";

import {
	bulkLabel,
	groupPacks,
	matchesSearch,
	packSection,
} from "./pack-sections";

describe("pack sections", () => {
	test("keys pick the section", () => {
		expect(packSection("core")).toBe("titan");
		expect(packSection("mode-mvm")).toBe("modes");
		expect(packSection("maps-cp")).toBe("maps");
		expect(packSection("maps")).toBe("maps");
		expect(packSection("mapsfoo")).toBe("titan");
		expect(packSection("maps-titan")).toBe("titan");
		expect(packSection("weare-titan", "pictures")).toBe("pictures");
		expect(packSection("mysthud")).toBe("mods");
		expect(packSection("mvm-upgrades-premium")).toBe("mods");
		expect(packSection("payload-bar")).toBe("mods");
	});

	test("groups keep section order and drop empty sections", () => {
		const groups = groupPacks([
			{ key: "maps-cp" },
			{ key: "core" },
			{ key: "maps-koth" },
		]);
		expect(groups.map((g) => g.id)).toEqual(["titan", "maps"]);
		expect(groups[1]?.packs.map((p) => p.key)).toEqual([
			"maps-cp",
			"maps-koth",
		]);
	});

	test("bulk button says Update all only when every pack is an update", () => {
		expect(bulkLabel([{ status: "outdated" }, { status: "outdated" }])).toBe(
			"Update all (2)"
		);
		expect(
			bulkLabel([{ status: "outdated" }, { status: "not_installed" }])
		).toBe("Install all (2)");
		expect(bulkLabel([])).toBe("Install all (0)");
	});

	test("search takes words in any order, from the name or description", () => {
		const surf = {
			description: "Surf maps from Titan's library.",
			name: "Surf",
		};
		expect(matchesSearch(surf, "")).toBe(true);
		expect(matchesSearch(surf, " MAPS surf ")).toBe(true);
		expect(matchesSearch(surf, "surf jump")).toBe(false);
	});
});
