/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { NavLayout } from "@hype/contracts/nav-layout";
import { PRIMARY_NAV_HREFS } from "@/config/nav";
import {
	editTime,
	emptyLayout,
	navId,
	parseNav,
	type SavedNav,
	serializeNav,
	settleNav,
} from "./nav-layout";

const layout = (updatedAt = "2026-12-15T10:00:00.000Z"): NavLayout => ({
	sections: [{ hidden: ["sfm"], id: "main", order: ["forum", "chat", "shop"] }],
	updatedAt,
	version: 1,
});
const saved = (owner: string | null = "u1"): SavedNav => ({
	layout: layout(),
	owner,
});

describe("the cookie", () => {
	test("keeps order, hidden rows, time and owner", () => {
		for (const nav of [saved(), saved(null)]) {
			expect(parseNav(serializeNav(nav))).toEqual(nav);
		}
	});

	test("a reset is kept, with its time", () => {
		const reset: SavedNav = {
			layout: emptyLayout(new Date("2026-12-15T11:00:00.000Z")),
			owner: "u1",
		};
		expect(parseNav(serializeNav(reset))).toEqual(reset);
	});

	test("needs no escaping and stays small with every row in it", () => {
		const ids = PRIMARY_NAV_HREFS.map(navId);
		const value = serializeNav({
			layout: {
				...layout(),
				sections: [{ hidden: ids, id: "main", order: ids }],
			},
			owner: "0123456789abcdef01234567",
		});
		expect(encodeURIComponent(value)).toBe(value);
		expect(value.length).toBeLessThan(600);
	});

	test("keeps the account menu and its submenus too", () => {
		const moved: SavedNav = {
			layout: {
				...layout(),
				sections: [
					...layout().sections,
					{ hidden: [], id: "menu", order: ["menu.help", "insights"] },
					{ hidden: ["terms"], id: "legal", order: [] },
				],
			},
			owner: "u1",
		};
		expect(parseNav(serializeNav(moved))).toEqual(moved);
	});

	test("an address elsewhere has an id a cookie can hold", () => {
		expect(navId("https://github.com/titantf/titan/releases")).toBe(
			"github.com.titantf.titan.releases"
		);
	});

	test("anything else is no layout", () => {
		for (const value of [
			undefined,
			"",
			"1~zz",
			"2~abc~~chat~",
			"1~abc~~chat~~extra",
			"2~abc~",
			"2~abc~~~chat~",
			"2~abc~~menu~chat~~menu~forum~",
			"2~abc~~not an id~chat~",
			"1~~~chat~",
			"1~-5~~chat~",
			"1~abc~not an id~chat~",
			"1~abc~~chat!chat~",
			"1~abc~~<b>~",
			`1~abc~~${"x".repeat(65)}~`,
			`1~abc~~${Array.from({ length: 65 }, (_, i) => `p${i}`).join("!")}~`,
			"1~zzzzzzzzzzzzzz~~chat~",
		]) {
			expect(parseNav(value)).toBeNull();
		}
	});
});

describe("editTime", () => {
	test("is never before the last save", () => {
		const last = layout("2030-01-01T00:00:00.000Z");
		expect(editTime(last, Date.parse("2026-12-15")).toISOString()).toBe(
			"2030-01-01T00:00:00.001Z"
		);
		expect(editTime(null, 5).getTime()).toBe(5);
	});
});

describe("settleNav", () => {
	const older = layout("2026-12-15T09:00:00.000Z");
	const newer = layout("2026-12-15T11:00:00.000Z");

	test("the newer copy wins", () => {
		expect(settleNav(saved(), older, "u1")).toBe("push");
		expect(settleNav(saved(), newer, "u1")).toBe("take");
		expect(settleNav(saved(), layout(), "u1")).toBe("keep");
	});

	test("a layout made signed out goes to the account you sign in to", () => {
		expect(settleNav(saved(null), null, "u1")).toBe("push");
		expect(settleNav(saved(null), older, "u1")).toBe("push");
		expect(settleNav(saved(null), newer, "u1")).toBe("take");
	});

	test("never hands one account's layout to another", () => {
		expect(settleNav(saved("u2"), null, "u1")).toBe("take");
		expect(settleNav(saved("u2"), older, "u1")).toBe("take");
	});

	test("nothing here: the account's, or the default", () => {
		expect(settleNav(null, older, "u1")).toBe("take");
		expect(settleNav(null, null, "u1")).toBe("keep");
	});
});
