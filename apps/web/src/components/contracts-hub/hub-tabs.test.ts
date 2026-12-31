import { describe, expect, test } from "bun:test";

import {
	BAR_TABS,
	BIG_TABS,
	BOARD_TABS,
	CONTRACTS_TABS,
	guildContracts,
	HEADER_TABS,
	isBigTab,
	isHandlerInLayout,
	isHandlerInPage,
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
			// It is the page's description in search results too.
			expect(TAB_LINE[tab].length).toBeGreaterThanOrEqual(65);
			expect(TAB_LINE[tab].length).toBeLessThanOrEqual(160);
			expect(TAB_LINE[tab]).not.toMatch(OLD_WORDS_RE);
		}
	});

	test("the Handler stays in place when a bare /contracts gets its tab's address", () => {
		for (const tab of CONTRACTS_TABS) {
			const opened = [
				isHandlerInLayout("/contracts"),
				isHandlerInPage("/contracts", tab),
			];
			const moved = [
				isHandlerInLayout(TAB_HREF[tab]),
				isHandlerInPage(TAB_HREF[tab], tab),
			];
			const expected = isBigTab(tab) ? 0 : 1;
			expect(opened.filter(Boolean)).toHaveLength(expected);
			expect(moved.filter(Boolean)).toHaveLength(expected);
		}
	});

	test("community (#1504) and team contracts (#1251) have their own tabs", () => {
		expect(HEADER_TABS.map((tab) => TAB_TITLE[tab])).toEqual([
			"Market",
			"Side Hustle",
			"Elite",
			"Guild",
			"Daily",
			"Campaign",
			"Community",
			"Team",
		]);
		expect(TAB_HREF.community).toBe("/contracts/community");
		expect(TAB_HREF.team).toBe("/contracts/team");
	});

	test("the quiet bar has one entry for the four big tabs (#1667)", () => {
		expect(BIG_TABS.map((tab) => TAB_HREF[tab])).toEqual([
			"/contracts/market",
			"/contracts/side",
			"/contracts/elite",
			"/contracts/guild",
		]);
		expect(BAR_TABS.filter(isBigTab)).toEqual(["market"]);
		expect(BAR_TABS).toHaveLength(HEADER_TABS.length - 3);
	});

	test("a saved view opens the tab it was saved on", () => {
		expect(tabOfView(null)).toBe("market");
		expect(tabOfView(viewOf({}))).toBe("market");
		expect(tabOfView(viewOf({ kind: ["quest"] }))).toBe("daily");
		expect(tabOfView(viewOf({ kind: ["side"] }))).toBe("side");
		expect(tabOfView(viewOf({ kind: ["class"] }))).toBe("elite");
		// Saved on the market while its kinds shared one tab.
		expect(tabOfView(viewOf({ kind: ["job", "side"] }))).toBe("market");
		expect(tabOfView(viewOf({ kind: ["challenge"] }))).toBe("campaign");
		// A mix with the daily ones belongs to no one tab: Daily.
		expect(tabOfView(viewOf({ kind: ["job", "quest"] }))).toBe("daily");
	});

	test("a tab keeps only its own kinds, and saves them written out", () => {
		expect(
			scopeView(viewOf({ kind: ["quest", "side"] }), "market").kind
		).toEqual([]);
		expect(scopeView(viewOf({ kind: ["quest"] }), "daily").kind).toEqual([]);
		expect(savedView(viewOf({}), "elite").kind).toEqual(["class"]);
		for (const tab of BOARD_TABS) {
			expect(tabOfView(savedView(viewOf({}), tab))).toBe(tab);
		}
		expect(tabOfView(savedView(viewOf({}), "daily"))).toBe("daily");
	});

	test("the board's tabs have no status filter: each state has a section", () => {
		const claimed = viewOf({ sort: "reward", status: ["claimed"] });
		expect(scopeView(claimed, "side")).toEqual(viewOf({ sort: "reward" }));
		expect(scopeView(claimed, "daily").status).toEqual(["claimed"]);
	});

	test("a tab's hub holds only its contracts", () => {
		const hub = sampleHub(Date.UTC(2026, 0, 1, 12), "busy");
		const daily = scopeHub(hub, "daily");
		expect(daily.contracts.length).toBeGreaterThan(0);
		expect(daily.contracts.every((c) => c.kind === "quest")).toBe(true);
		expect(daily.view).toBeUndefined();
		const board = BOARD_TABS.map((tab) => scopeHub(hub, tab).contracts);
		expect(board.map((list) => [...new Set(list.map((c) => c.kind))])).toEqual([
			["job"],
			["side"],
			["class"],
		]);
		expect(daily.contracts.length + board.flat().length).toBeLessThan(
			hub.contracts.length + 1
		);
	});

	test("a guild contract is on the Guild tab and on no other (#1655)", () => {
		const hub = sampleHub(Date.UTC(2026, 0, 1, 12), "busy");
		const [job] = scopeHub(hub, "market").contracts;
		if (!job) {
			throw new Error("the sample has no market contract");
		}
		const marked = { ...job, guildContractId: "pick" };
		const mixed = {
			...hub,
			contracts: hub.contracts.map((c) => (c.id === job.id ? marked : c)),
		};
		expect(guildContracts(hub)).toEqual([]);
		expect(guildContracts(mixed)).toEqual([marked]);
		for (const tab of BOARD_TABS) {
			expect(scopeHub(mixed, tab).contracts).not.toContain(marked);
		}
	});

	test("the progress time is about the tab's own contracts (#1434)", () => {
		const hub = sampleHub(Date.UTC(2026, 0, 1, 12), "busy");
		const [quest] = scopeHub(hub, "daily").contracts;
		const [job] = scopeHub(hub, "market").contracts;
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
		expect(scopeHub(mixed, "market").syncedAt).toBe(newer);
	});
});
