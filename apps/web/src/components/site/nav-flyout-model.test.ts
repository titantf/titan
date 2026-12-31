/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { isOpenHref } from "@/config/nav-rules";

import {
	flyoutLeft,
	flyoutStep,
	flyoutTop,
	inSafePath,
	isMenuKey,
	openTrail,
	pruneTree,
	rowStep,
	subFlyoutLeft,
} from "./nav-flyout-model";

interface Page {
	href: string;
	pages?: Page[];
	title: string;
}

// Community > Stats > Seasons, Activity, Arcade, and one level deeper.
const TREE: Page[] = [
	{ href: "/community/feed", title: "Feed" },
	{
		href: "/leaderboards",
		pages: [
			{ href: "/leaderboards/seasons", title: "Seasons" },
			{ href: "/leaderboards/activity", title: "Activity" },
			{
				href: "/leaderboards/arcade",
				pages: [{ href: "/leaderboards/arcade/farm", title: "Farm" }],
				title: "Arcade",
			},
		],
		title: "Stats",
	},
	{
		href: "/events",
		pages: [{ href: "/raids", title: "Raids" }],
		title: "Events",
	},
];
const opens = (pathname: string) => (href: string) =>
	pathname === href || pathname.startsWith(`${href}/`);

describe("menu tree at any depth (#893)", () => {
	test("the trail runs from the top down to the open page", () => {
		expect(openTrail(TREE, opens("/leaderboards/activity"))).toEqual([
			"/leaderboards",
			"/leaderboards/activity",
		]);
		expect(openTrail(TREE, opens("/leaderboards/arcade/farm"))).toEqual([
			"/leaderboards",
			"/leaderboards/arcade",
			"/leaderboards/arcade/farm",
		]);
	});

	test("a page outside its parent's address still opens the parent", () => {
		expect(openTrail(TREE, opens("/raids/42"))).toEqual(["/events", "/raids"]);
	});

	test("the parent itself, and nothing when no page is open", () => {
		expect(openTrail(TREE, opens("/leaderboards"))).toEqual(["/leaderboards"]);
		expect(openTrail(TREE, opens("/shop"))).toEqual([]);
	});

	test("side by side, the closer address wins (#1334)", () => {
		const market: Page[] = [
			{ href: "/market", title: "Listings" },
			{ href: "/market/orders", title: "Your orders" },
			{ href: "/market/mine", title: "My market" },
			{ href: "/inventory?category=Chest", title: "Chests" },
		];
		const at = (pathname: string, search = "") =>
			openTrail(market, (href) => isOpenHref(pathname, search, href));
		expect(at("/market")).toEqual(["/market"]);
		expect(at("/market/orders")).toEqual(["/market/orders"]);
		expect(at("/market/mine", "sort=price")).toEqual(["/market/mine"]);
		// A filtered list is open only with its filter on.
		expect(at("/inventory", "sort=new&category=Chest")).toEqual([
			"/inventory?category=Chest",
		]);
		expect(at("/inventory", "category=Hat")).toEqual([]);
	});

	test("hidden entries go at every depth", () => {
		const kept = pruneTree(TREE, (item) => item.title !== "Farm");
		expect(kept[1]?.pages?.[2]?.pages).toEqual([]);
		expect(pruneTree(TREE, (item) => item.title !== "Stats")).toHaveLength(2);
	});
});

describe("flyoutStep (#893 keyboard)", () => {
	test("arrows move through the links and wrap at the ends", () => {
		expect(flyoutStep("ArrowDown", -1, 4)).toBe(0);
		expect(flyoutStep("ArrowDown", 0, 4)).toBe(1);
		expect(flyoutStep("ArrowDown", 3, 4)).toBe(0);
		expect(flyoutStep("ArrowUp", 2, 4)).toBe(1);
		expect(flyoutStep("ArrowUp", 0, 4)).toBe(3);
		expect(flyoutStep("ArrowUp", -1, 4)).toBe(3);
	});

	test("Home and End go to the first and last link", () => {
		expect(flyoutStep("Home", 2, 4)).toBe(0);
		expect(flyoutStep("End", 0, 4)).toBe(3);
	});

	test("Right opens a link's own pages, only when it has some", () => {
		expect(flyoutStep("ArrowRight", 1, 4, true)).toBe("open");
		expect(flyoutStep("ArrowRight", 1, 4, false)).toBeNull();
	});

	test("Left goes back one level, Esc and Tab close them all", () => {
		expect(flyoutStep("ArrowLeft", 1, 4)).toBe("back");
		expect(flyoutStep("Escape", 1, 4)).toBe("close-all");
		expect(flyoutStep("Tab", 1, 4)).toBe("close-all");
		expect(flyoutStep("Escape", -1, 0)).toBe("close-all");
	});

	test("other keys are left alone", () => {
		expect(flyoutStep("a", 1, 4)).toBeNull();
		expect(flyoutStep("Enter", 1, 4, true)).toBeNull();
		expect(flyoutStep("ArrowDown", -1, 0)).toBeNull();
	});
});

describe("rowStep (#893 keyboard on a row)", () => {
	test("Right opens the flyout of a shut group, or goes into an open one", () => {
		expect(rowStep("ArrowRight", { expanded: false, open: false })).toBe(
			"open"
		);
		expect(rowStep("ArrowRight", { expanded: true, open: false })).toBe(
			"first-child"
		);
	});

	test("Left closes the flyout first, then shuts the group", () => {
		expect(rowStep("ArrowLeft", { expanded: true, open: true })).toBe("close");
		expect(rowStep("ArrowLeft", { expanded: true, open: false })).toBe(
			"collapse"
		);
		expect(rowStep("ArrowLeft", { expanded: false, open: false })).toBeNull();
	});

	test("Esc closes an open flyout, other keys are left alone", () => {
		expect(rowStep("Escape", { expanded: false, open: true })).toBe("close");
		expect(rowStep("Escape", { expanded: false, open: false })).toBeNull();
		expect(rowStep("ArrowDown", { expanded: false, open: false })).toBeNull();
	});
});

describe("isMenuKey", () => {
	const plain = { altKey: false, ctrlKey: false, metaKey: false };

	test("a key on its own is the menu's", () => {
		expect(isMenuKey(plain)).toBe(true);
	});

	test("the browser's Back and Forward keys are left alone", () => {
		expect(isMenuKey({ ...plain, altKey: true })).toBe(false);
		expect(isMenuKey({ ...plain, metaKey: true })).toBe(false);
		expect(isMenuKey({ ...plain, ctrlKey: true })).toBe(false);
	});
});

describe("flyout placement", () => {
	test("sits level with its row while it fits", () => {
		expect(flyoutTop(200, 300, 900)).toBe(200);
	});

	test("moves up to stay inside the window", () => {
		expect(flyoutTop(800, 300, 900)).toBe(592);
	});

	test("never goes above the top edge, even when taller than the window", () => {
		expect(flyoutTop(100, 1200, 900)).toBe(8);
	});

	test("opens just past the open rail", () => {
		expect(flyoutLeft({ openWidth: 272, pad: 16, railLeft: 0 })).toBe(
			16 + 272 + 8
		);
		// The rail docked beside the page starts further in.
		expect(flyoutLeft({ openWidth: 272, pad: 16, railLeft: 400 })).toBe(
			400 + 16 + 272 + 8
		);
		// The player dragged the rail wider (#1820).
		expect(flyoutLeft({ openWidth: 360, pad: 16, railLeft: 0 })).toBe(384);
	});

	test("the quiet look's rail opens it past its own edge", () => {
		expect(
			flyoutLeft({ openWidth: 272, pad: 16, quietRight: 208, railLeft: 0 })
		).toBe(216);
	});

	test("a sub-flyout opens right of its flyout, or left when out of room", () => {
		const parent = { left: 300, right: 540 };
		expect(subFlyoutLeft(parent, 240, 1400)).toBe(544);
		expect(subFlyoutLeft(parent, 240, 700)).toBe(56);
		// No room on either side: as far right as fits.
		expect(subFlyoutLeft({ left: 100, right: 340 }, 240, 400)).toBe(152);
	});
});

describe("safe pointer path to a sub-flyout", () => {
	const sub = { bottom: 400, left: 500, right: 740, top: 100 };

	test("a diagonal move towards it is safe", () => {
		expect(inSafePath({ x: 400, y: 120 }, { x: 420, y: 140 }, sub)).toBe(true);
		expect(inSafePath({ x: 400, y: 300 }, { x: 430, y: 250 }, sub)).toBe(true);
	});

	test("moving away or straight down the list is not", () => {
		expect(inSafePath({ x: 400, y: 120 }, { x: 380, y: 140 }, sub)).toBe(false);
		expect(inSafePath({ x: 400, y: 120 }, { x: 400, y: 160 }, sub)).toBe(false);
	});

	test("works for a sub-flyout opened on the left", () => {
		const left = { bottom: 400, left: 60, right: 296, top: 100 };
		expect(inSafePath({ x: 320, y: 200 }, { x: 305, y: 210 }, left)).toBe(true);
		expect(inSafePath({ x: 320, y: 200 }, { x: 340, y: 210 }, left)).toBe(
			false
		);
	});
});
