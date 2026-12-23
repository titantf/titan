import { describe, expect, test } from "bun:test";

import {
	HEADER_TABS,
	savedView,
	scopeHub,
	scopeView,
	TAB_HREF,
	TAB_LINE,
	TAB_TITLE,
	tabOfView,
} from "./hub-tabs";
import { viewOf } from "./hub-url";
import { sampleHub } from "./sample-hub";

const OLD_WORDS_RE = /\b(jobs?|quests?|challenges?)\b/i;

describe("contracts tabs", () => {
	test("each tab has one plain line in the new words", () => {
		for (const tab of HEADER_TABS) {
			expect(TAB_LINE[tab].length).toBeGreaterThan(10);
			expect(TAB_LINE[tab]).not.toMatch(OLD_WORDS_RE);
		}
	});

	test("community (#1504) and team contracts (#1251) have their own tabs", () => {
		expect(HEADER_TABS.map((tab) => TAB_TITLE[tab])).toEqual([
			"Daily",
			"Campaign",
			"Community",
			"Team",
			"Market",
		]);
		expect(TAB_HREF.community).toBe("/contracts/community");
		expect(TAB_HREF.team).toBe("/contracts/team");
	});

	test("a saved view opens the tab it was saved on", () => {
		expect(tabOfView(null)).toBe("daily");
		expect(tabOfView(viewOf({}))).toBe("daily");
		expect(tabOfView(viewOf({ kind: ["quest"] }))).toBe("daily");
		expect(tabOfView(viewOf({ kind: ["job", "side"] }))).toBe("bounties");
		expect(tabOfView(viewOf({ kind: ["challenge"] }))).toBe("campaign");
		// A mix belongs to no one tab: Daily, the default.
		expect(tabOfView(viewOf({ kind: ["job", "quest"] }))).toBe("daily");
	});

	test("a tab keeps only its own kinds, and saves them written out", () => {
		expect(
			scopeView(viewOf({ kind: ["quest", "side"] }), "bounties").kind
		).toEqual(["side"]);
		expect(scopeView(viewOf({ kind: ["quest"] }), "daily").kind).toEqual([]);
		expect(savedView(viewOf({}), "bounties").kind).toEqual([
			"job",
			"side",
			"class",
		]);
		expect(savedView(viewOf({ kind: ["class"] }), "bounties").kind).toEqual([
			"class",
		]);
		expect(tabOfView(savedView(viewOf({}), "bounties"))).toBe("bounties");
		expect(tabOfView(savedView(viewOf({}), "daily"))).toBe("daily");
	});

	test("a tab's hub holds only its contracts", () => {
		const hub = sampleHub(Date.UTC(2026, 0, 1, 12), "busy");
		const daily = scopeHub(hub, "daily");
		expect(daily.contracts.length).toBeGreaterThan(0);
		expect(daily.contracts.every((c) => c.kind === "quest")).toBe(true);
		expect(daily.view).toBeUndefined();
		const bounties = scopeHub(hub, "bounties");
		expect(
			bounties.contracts.every((c) => ["job", "side", "class"].includes(c.kind))
		).toBe(true);
		expect(daily.contracts.length + bounties.contracts.length).toBeLessThan(
			hub.contracts.length + 1
		);
	});

	test("the progress time is about the tab's own contracts (#1434)", () => {
		const hub = sampleHub(Date.UTC(2026, 0, 1, 12), "busy");
		const [quest] = scopeHub(hub, "daily").contracts;
		const [job] = scopeHub(hub, "bounties").contracts;
		if (!(quest && job)) {
			throw new Error("the sample has no daily and market contracts");
		}
		const older = "2026-01-01T08:00:00.000Z";
		const newer = "2026-01-01T09:00:00.000Z";
		const mixed = {
			...hub,
			contracts: [
				{ ...quest, lastProgressAt: null },
				{ ...job, id: "a", lastProgressAt: newer },
				{ ...job, id: "b", lastProgressAt: older },
			],
			syncedAt: newer,
		};
		expect(scopeHub(mixed, "daily").syncedAt).toBeNull();
		expect(scopeHub(mixed, "bounties").syncedAt).toBe(newer);
	});
});
