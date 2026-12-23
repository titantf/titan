import { describe, expect, test } from "bun:test";

import { EXTERNAL_LINKS } from "@/lib/external-links";

import { ACCOUNT_MENU_HREFS } from "./account-menu";
import { MAIN_TAB_HREFS } from "./main-tabs";
import { primaryNav } from "./nav";
import { SITE_FOOTER_COLUMNS } from "./site-links";

describe("the old site footer's links (#759, #1054)", () => {
	const inMenus = ACCOUNT_MENU_HREFS.flatMap((menu) => menu.hrefs);
	const onRail = new Set<string>([
		...MAIN_TAB_HREFS,
		...primaryNav.map((item) => item.href as string),
	]);

	test("each opens from an account submenu or the rail", () => {
		const footer = SITE_FOOTER_COLUMNS.flatMap((column) => column.hrefs);
		const lost = footer.filter(
			(href) => !(inMenus.includes(href) || onRail.has(href))
		);
		expect(lost).toEqual([]);
		for (const href of [
			"/updates",
			"/return-of-the-legends",
			"/events",
			"/weare",
			"/servers/sponsored",
			"/downloads",
		]) {
			expect(onRail.has(href)).toBe(true);
		}
		// Creator sponsorship moved to Help and support (#1334).
		expect(inMenus).toContain("/sponsorship");
	});

	test("Discord and the Steam group are rows of More from Titan", () => {
		const titan = ACCOUNT_MENU_HREFS.find((menu) => menu.id === "titan");
		expect(titan?.hrefs).toContain(EXTERNAL_LINKS.discord);
		expect(titan?.hrefs).toContain(EXTERNAL_LINKS.steamGroup);
	});
});
