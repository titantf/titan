/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { SEEN_BADGES_MAX } from "@hype/contracts/core";
import { hereSince, showsNewBadge } from "@hype/site/lib/new-badges/account";
import { rowId } from "@hype/site/lib/new-badges/rules";
import { DATED_ROWS } from "@hype/site/lib/new-badges/setting-rows";
import {
	createSeenStore,
	firstVisit,
	isBadgeId,
} from "@hype/site/lib/new-badges/store";

import { WORDS } from "./game-settings";
import {
	GAME_MARKS,
	gameLabelId,
	markOfGameSetting,
	markOfSetting,
	marksInGroup,
	newMarksAt,
	SETTING_MARKS,
	SITE_ROWS,
	wayTo,
} from "./setting-dates";
import { SETTINGS, type SettingKey } from "./settings-index";
import { accountItems, type NavItem, SIDEBAR_ITEMS } from "./sidebar-items";

/**
 * From before settings had dates (#2999). This list is closed: a new setting
 * gets its day in setting-dates.ts instead.
 */
const FROM_BEFORE: readonly SettingKey[] = [
	"tf2-folder",
	"tf2-install",
	"launch-options",
	"auto-update",
	"concurrency",
	"theme",
	"close-to-tray",
	"sidebar",
	"updates",
	"logs",
	"licenses",
	"quit",
];

const ALL = [...SETTING_MARKS, ...GAME_MARKS];
const DAY = 24 * 60 * 60 * 1000;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const at = (day: string) => Date.parse(day);

const itemOf = (items: readonly NavItem[], id: string): NavItem => {
	const item = items.find((one) => one.id === id);
	if (!item) {
		throw new Error(`No row ${id}`);
	}
	return item;
};
const HOME = itemOf(SIDEBAR_ITEMS, "home");
const DOWNLOADS = itemOf(SIDEBAR_ITEMS, "downloads");
const SETTINGS_ROW = itemOf(accountItems(), "menu.settings");

describe("dates of settings", () => {
	test("every setting has a day, or is from before", () => {
		const keys = Object.keys(SETTINGS) as SettingKey[];
		const undated = keys.filter((key) => !markOfSetting(key));
		expect(undated.sort()).toEqual([...FROM_BEFORE].sort());
	});

	test("every setting of TF2 has a day, and none is left of one that went", () => {
		expect(GAME_MARKS.map(({ of }) => of).sort()).toEqual(
			Object.keys(WORDS).sort()
		);
	});

	test("a row titan.tf has too goes by the site's day and id", () => {
		for (const [key, anchor] of Object.entries(SITE_ROWS)) {
			const mark = SETTING_MARKS.find(({ of }) => of === key);
			const row = DATED_ROWS.find((one) => one.anchor === anchor);
			expect(row).toBeDefined();
			expect(mark?.since).toBe(row?.since ?? "");
			expect(mark?.id).toBe(rowId(anchor));
		}
	});

	test("days are real, ids fit the account's list and are used once", () => {
		for (const { id, since } of ALL) {
			expect(since).toMatch(DATE);
			expect(Number.isNaN(at(since))).toBe(false);
			expect(isBadgeId(id)).toBe(true);
		}
		const ids = ALL.map(({ id }) => id);
		expect(new Set(ids).size).toBe(ids.length);
		const site = new Set(DATED_ROWS.map(({ anchor }) => rowId(anchor)));
		const shared = Object.values(SITE_ROWS).map(rowId);
		expect(ids.filter((id) => site.has(id)).sort()).toEqual(shared.sort());
		expect(ids.length + site.size).toBeLessThan(SEEN_BADGES_MAX);
	});

	test("a section has the marks of its own settings", () => {
		expect(marksInGroup("Game").sort()).toEqual([
			"l-chat-prefix",
			"l-idle-mode",
		]);
		expect(marksInGroup("Downloads")).toEqual([]);
		expect(marksInGroup("Notifications")).toHaveLength(4);
	});

	test("the marks name the rows the pages draw", () => {
		expect(SETTING_MARKS.map(({ anchor }) => anchor)).toContain(
			"setting-idle-mode"
		);
		expect(GAME_MARKS.map(({ anchor }) => anchor)).toContain(
			gameLabelId("fov")
		);
		expect(markOfGameSetting("hitSound")).toBe("g-hitsound");
	});
});

describe("what is new", () => {
	const now = at("2026-12-28") + DAY / 2;

	test("for 30 days, and not before its day", () => {
		const idle = at("2026-12-21");
		expect(newMarksAt(0, idle - 1)).not.toContain("l-idle-mode");
		expect(newMarksAt(0, idle)).toContain("l-idle-mode");
		expect(newMarksAt(0, idle + 30 * DAY - 1)).toContain("l-idle-mode");
		expect(newMarksAt(0, idle + 30 * DAY)).not.toContain("l-idle-mode");
	});

	test("only what came after the player joined", () => {
		const joined = hereSince({
			profile: { createdAt: "2026-12-22T10:00:00Z" },
		});
		const fresh = newMarksAt(joined ?? 0, now);
		expect(fresh).not.toContain("l-idle-mode");
		expect(fresh).toContain("l-chat-prefix");
		const today = hereSince({
			profile: { createdAt: "2026-12-28T10:00:00Z" },
		});
		expect(newMarksAt(today ?? 0, now)).toEqual([]);
	});

	test("an account without a join date is an old one", () => {
		const since = hereSince({ profile: { createdAt: null } });
		expect(since).toBe(0);
		expect(newMarksAt(since ?? now, now)).toHaveLength(ALL.length);
	});

	test("signed out: from the first visit on, which is kept", () => {
		const kept = new Map<string, string>();
		const storage = {
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => {
				kept.set(key, value);
			},
		};
		expect(newMarksAt(firstVisit(storage, now), now)).toEqual([]);
		kept.clear();
		firstVisit(storage, at("2026-12-24"));
		expect(newMarksAt(firstVisit(storage, now), now)).toEqual([
			"l-chat-prefix",
		]);
		createSeenStore(storage).mark(["l-chat-prefix"]);
		expect(createSeenStore(storage).has("l-chat-prefix")).toBe(true);
	});

	test("seen on titan.tf is seen here", () => {
		const id = markOfSetting("lite") ?? "";
		expect(showsNewBadge(id, false, [])).toBe(true);
		expect(showsNewBadge(id, false, [rowId("setting-lite")])).toBe(false);
	});
});

describe("the way there", () => {
	const none = new Set<string>();
	const setting = new Set(["l-idle-mode"]);
	const game = new Set(["g-fov"]);

	test("Settings has the word, Downloads a dot, the rest nothing", () => {
		expect(wayTo(SETTINGS_ROW, setting)).toBe("itself");
		expect(wayTo(SETTINGS_ROW, game)).toBeNull();
		expect(wayTo(DOWNLOADS, game)).toBe("inside");
		expect(wayTo(DOWNLOADS, setting)).toBeNull();
		expect(wayTo(HOME, new Set([...setting, ...game]))).toBeNull();
	});

	test("a row says it for the pages under it", () => {
		const home = { ...HOME, children: [SETTINGS_ROW] };
		expect(wayTo(home, setting)).toBe("inside");
		expect(wayTo(home, none)).toBeNull();
		expect(wayTo({ ...SETTINGS_ROW, children: [DOWNLOADS] }, game)).toBe(
			"inside"
		);
	});
});
