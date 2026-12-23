/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { rangesOf, SETTINGS, searchSettings } from "./settings-index";

const keysOf = (query: string, shown?: Parameters<typeof searchSettings>[1]) =>
	searchSettings(query, shown).flatMap((group) =>
		group.matches.map((match) => match.key)
	);

describe("settings search", () => {
	test("nothing typed finds nothing", () => {
		expect(searchSettings("   ")).toEqual([]);
	});

	test("every word must match, in any order and case", () => {
		expect(keysOf("WINDOW tray")).toEqual(["close-to-tray"]);
		expect(keysOf("tray nonsense")).toEqual([]);
	});

	test("matches the description and the extra words", () => {
		expect(keysOf("parallel")).toEqual(["concurrency"]);
		expect(keysOf("dark")).toEqual(["theme"]);
	});

	test("a section name finds its rows, grouped in page order", () => {
		const groups = searchSettings("downloads");
		expect(groups.map((group) => group.title)).toContain("Downloads");
		const downloads = groups.find((group) => group.title === "Downloads");
		expect(downloads?.matches.map((match) => match.key)).toEqual([
			"auto-update",
			"concurrency",
		]);
	});

	test("rows whose name matches come first in a section", () => {
		// "title bar" is only in the two season rows' descriptions: page order.
		const app = searchSettings("title bar").find((g) => g.title === "App");
		expect(app?.matches.map((match) => match.key)).toEqual([
			"seasonal-effects",
			"season-preview",
		]);
		const named = searchSettings("tf2").find((g) => g.title === "Game");
		expect(named?.matches[0]?.key).toBe("tf2-install");
	});

	test("Idle mode is found by what players call it", () => {
		for (const query of ["idle", "afk", "textmode", "text-only", "drops"]) {
			expect(keysOf(query)).toContain("idle-mode");
		}
	});

	test("the Windows notifications are found, also by a kind", () => {
		const [group, ...others] = searchSettings("notifications");
		expect(others).toEqual([]);
		expect(group?.title).toBe("Notifications");
		expect(group?.matches[0]?.key).toBe("notices");
		expect(group?.matches).toHaveLength(4);
		expect(keysOf("private message")).toEqual(["notices-text"]);
		expect(keysOf("trading")).toEqual(["notices-kinds"]);
	});

	test("rows the page does not show are left out", () => {
		expect(keysOf("which")).toEqual(["tf2-install"]);
		expect(keysOf("which", (key) => key !== "tf2-install")).toEqual([]);
	});

	test("every row has a name, a description and a section", () => {
		for (const info of Object.values(SETTINGS)) {
			expect(info.label.length).toBeGreaterThan(0);
			expect(info.description.length).toBeGreaterThan(0);
			expect(["App", "Downloads", "Game", "Notifications"]).toContain(
				info.group
			);
		}
	});
});

describe("rangesOf", () => {
	test("marks every place a word appears, overlaps merged", () => {
		expect(rangesOf("Close to tray", ["to", "tray"])).toEqual([
			[6, 8],
			[9, 13],
		]);
		expect(rangesOf("aaaa", ["aa", "aaa"])).toEqual([[0, 4]]);
		expect(rangesOf("Logs", ["x"])).toEqual([]);
	});
});
