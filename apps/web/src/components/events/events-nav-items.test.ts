/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { navGroups } from "@/config/nav";

import { EVENTS_NAV } from "./events-nav-items";

describe("events sub-navigation", () => {
	test("uses the sidebar's names for the same pages", () => {
		const events = navGroups
			.flatMap((g) => g.items)
			.find((item) => "href" in item && item.href === "/events");
		const sidebar = new Map<string, string>(
			(events && "children" in events ? (events.children ?? []) : []).map(
				(c) => [c.href, c.title]
			)
		);
		expect(sidebar.size).toBeGreaterThan(0);
		for (const link of EVENTS_NAV) {
			const title = sidebar.get(link.href);
			if (title) {
				expect(link.label).toBe(title);
			}
		}
		// "Calendar" names exactly one page: /calendar.
		expect(EVENTS_NAV.filter((l) => l.label === "Calendar")).toEqual([
			{ href: "/calendar", label: "Calendar" },
		]);
	});
});
