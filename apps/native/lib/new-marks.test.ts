/// <reference types="bun" />
// The app's "New" marks (titan#3000): which of the site's dated pages and
// settings it has, the way that leads to them, and to whom they show.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { badgeOfPage, badgeOfRow } from "@hype/contracts/new-badges/registry";

import {
	APP_MARKS,
	createNewMarks,
	freshMarks,
	MENUS,
	markOf,
	openedBy,
	SETTINGS,
	tabHasNew,
	withNews,
} from "./new-marks";

const ROOT = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const found = (path: string, what: RegExp) =>
	[...read(path).matchAll(what)].map((match) => match[1] ?? "").sort();

const TO = /\sto="([^"]+)"/g;
const ANCHOR = /\sanchor="([^"]+)"/g;
/** Rows of a settings screen that stand in a file of their own. */
const ROWS_OF: Partial<Record<string, string[]>> = {
	"/settings/notifications": [
		"components/guild-switches.tsx",
		"components/wishlist-switches.tsx",
	],
};
const PAGE = /<NewHere page="([^"]+)"/g;
const SCREEN = /\.tsx$/;
const LAYOUT = /_layout\.tsx$/;

const CAREER = badgeOfPage("/leaderboards/career") ?? "";
const STORM = badgeOfRow("setting-storm-reminders") ?? "";
const PHONE = badgeOfRow("setting-phone-notifications") ?? "";
const TABS = ["index", "servers", "market", "forum", "me"];

describe("what the app has of the site's dated pages and settings", () => {
	test("a page it has a screen for, not one that opens on the website", () => {
		const pages = APP_MARKS.flatMap(({ page }) => page ?? []);
		expect(pages).toContain("/leaderboards/career");
		expect(pages).not.toContain("/arcade/poker");
		expect(pages).not.toContain("/market/auctions");
	});

	test("every listed setting has a date, and its row carries the mark", () => {
		for (const [screen, anchors] of Object.entries(SETTINGS)) {
			expect(anchors.filter((anchor) => !badgeOfRow(anchor))).toEqual([]);
			const files = [`app${screen}.tsx`, ROWS_OF[screen] ?? []].flat();
			const rows = files.flatMap((file) => found(file, ANCHOR));
			expect(rows.sort()).toEqual([...anchors].sort());
		}
	});

	test("the rows of a tab are the ones it is listed with", () => {
		for (const [name, screens] of Object.entries(MENUS)) {
			expect(found(`app/(tabs)/${name}.tsx`, TO)).toEqual([...screens].sort());
		}
	});

	test("a tab leads to every one of them", () => {
		const lost = APP_MARKS.filter(
			({ id }) => !TABS.some((name) => tabHasNew(name, new Set([id])))
		);
		expect(lost).toEqual([]);
	});

	test("a dot ends at the word: a new part of an older screen shows it", () => {
		const shown = new Set(
			readdirSync(join(ROOT, "app"), { encoding: "utf8", recursive: true })
				.filter((path) => SCREEN.test(path) && !LAYOUT.test(path))
				.flatMap((path) => found(join("app", path), PAGE))
		);
		const lost = APP_MARKS.filter(
			({ id, page, screen }) =>
				page !== undefined &&
				markOf(screen, new Set([id])) === "inside" &&
				!shown.has(page)
		);
		expect(lost).toEqual([]);
	});
});

describe("the way to something new", () => {
	test("new settings: the word on the row of their screen, a dot on Me", () => {
		const ids = new Set([STORM]);
		expect(markOf("/settings/notifications", ids)).toBe("itself");
		expect(markOf("/notifications", ids)).toBeNull();
		expect(TABS.filter((name) => tabHasNew(name, ids))).toEqual(["me"]);
	});

	test("a new board on Leaderboards: a dot on its row and both tabs", () => {
		const ids = new Set([CAREER]);
		expect(markOf("/leaderboards", ids)).toBe("inside");
		expect(markOf("/events", ids)).toBeNull();
		expect(TABS.filter((name) => tabHasNew(name, ids))).toEqual([
			"index",
			"me",
		]);
	});

	test("nothing when all was opened", () => {
		expect(markOf("/leaderboards", new Set())).toBeNull();
		expect(TABS.some((name) => tabHasNew(name, new Set()))).toBe(false);
	});

	test("a screen clears its pages; its settings clear by their rows", () => {
		expect(openedBy("/leaderboards")).toContain(CAREER);
		expect(openedBy("/")).toEqual([]);
		expect(openedBy("/settings/notifications")).toEqual([]);
	});

	test("a screen reader hears it", () => {
		expect(withNews("Events", null)).toBe("Events");
		expect(withNews("Events", "itself")).toBe("Events, New");
		expect(withNews("Me", "inside")).toBe("Me, New inside");
	});
});

const NOW = Date.parse("2026-12-27T12:00:00Z");
const player = (createdAt: string | null, seenBadges: string[] = []) => ({
	profile: { createdAt },
	seenBadges,
});

describe("to whom it is new", () => {
	test("an account without a join date is old: all of it", () => {
		// A day on which each of them is out, and none for 30 days yet.
		const all = Date.parse("2027-01-02T12:00:00Z");
		const ids = freshMarks(player(null), [], all);
		expect([...ids].sort()).toEqual(APP_MARKS.map(({ id }) => id).sort());
	});

	test("only what came after they joined", () => {
		const ids = freshMarks(player("2026-12-23T18:00:00Z"), [], NOW);
		expect(ids.has(PHONE)).toBe(false);
		expect(ids.has(STORM)).toBe(true);
		const today = freshMarks(player("2026-12-27T10:00:00Z"), [], NOW);
		expect([PHONE, STORM, CAREER].some((id) => today.has(id))).toBe(false);
	});

	test("for 30 days", () => {
		const end = Date.parse("2027-01-23");
		expect(freshMarks(player(null), [], end - 1).has(STORM)).toBe(true);
		expect(freshMarks(player(null), [], end).has(STORM)).toBe(false);
	});

	test("not what was opened on the website or here", () => {
		const ids = freshMarks(player(null, [STORM]), [CAREER], NOW);
		expect(ids.has(STORM)).toBe(false);
		expect(ids.has(CAREER)).toBe(false);
		expect(ids.has(PHONE)).toBe(true);
	});

	test("nothing signed out, without a profile, or without the account's list", () => {
		expect(freshMarks(undefined, [], NOW).size).toBe(0);
		expect(freshMarks({ profile: null, seenBadges: [] }, [], NOW).size).toBe(0);
		expect(freshMarks({ profile: { createdAt: null } }, [], NOW).size).toBe(0);
	});
});

describe("the marks of the player who is signed in", () => {
	test("opening clears a mark, tells the rows, and is to be saved once", () => {
		const marks = createNewMarks();
		let told = 0;
		marks.subscribe(() => {
			told += 1;
		});
		marks.read("a", player(null), NOW);
		expect(marks.fresh().has(STORM)).toBe(true);
		expect(told).toBe(1);

		marks.open([STORM, "arcade"]);
		expect(marks.fresh().has(STORM)).toBe(false);
		expect(told).toBe(2);
		// The app has no Arcade: it never says that one was opened.
		expect(marks.unsaved([])).toEqual([STORM]);
		expect(marks.unsaved([STORM])).toEqual([]);

		marks.open([STORM]);
		expect(told).toBe(2);
	});

	test("an answer from before the save does not bring a mark back", () => {
		const marks = createNewMarks();
		marks.read("a", player(null), NOW);
		marks.open([STORM]);
		const before = marks.fresh();
		marks.read("a", player(null), NOW);
		expect(marks.fresh()).toBe(before);
	});

	test("the next account on this phone starts with its own list", () => {
		const marks = createNewMarks();
		marks.read("a", player(null), NOW);
		marks.open([STORM]);
		marks.read(null, undefined, NOW);
		expect(marks.fresh().size).toBe(0);
		marks.read("b", player(null), NOW);
		expect(marks.fresh().has(STORM)).toBe(true);
		expect(marks.unsaved([])).toEqual([]);
	});
});
