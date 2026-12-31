import { ART_PATH } from "@hype/contracts/art-path";
import { SHOP_SEASONAL_PATH } from "@hype/contracts/shop-paths";

import { INVENTORY_PAGES } from "./inventory-pages";
import { LEDGER_PAGES } from "./ledger-pages";
import { navGroups } from "./nav-groups";
import type { NavChild, NavItem } from "./nav-types";
import { OUTPOST_HREF, OUTPOST_PAGES } from "./outpost-pages";
import { SUPPLY_PAGES } from "./supply-pages";
import { TRADING_PAGES } from "./trading-pages";

/** The main items whose pages have the section's tabs over their title. */
const SECTION_HREFS = [OUTPOST_HREF, "/inventory", "/pets", "/bank", "/shop"];

const pathsOf = (pages: Record<string, { path: string }>) =>
	Object.values(pages).map((page) => page.path);

/** Views of a page that have an address of their own, below its tab. */
const VIEWS: Record<string, readonly string[]> = {
	"/bank/history": pathsOf(LEDGER_PAGES),
	"/collection": ["/collection/checklist", ART_PATH],
	"/inventory": pathsOf(INVENTORY_PAGES),
	"/shop": [SHOP_SEASONAL_PATH],
	"/supply": pathsOf(SUPPLY_PAGES),
	"/trading": pathsOf(TRADING_PAGES),
	[OUTPOST_HREF]: [OUTPOST_PAGES.mine.path, OUTPOST_PAGES.bookmarks.path],
};

type SectionPage = NavChild | NavItem;

export interface NavSection {
	/** The main item, then its subitems: the sidebar's own order (#1635). */
	pages: readonly SectionPage[];
	title: string;
}

const SECTIONS: readonly NavSection[] = navGroups
	.flatMap((group) => group.items)
	.filter((item): item is NavItem => SECTION_HREFS.includes(item.href))
	.map((item) => ({
		pages: [
			item,
			...(item.children ?? []).filter((child) => !child.paletteOnly),
		],
		title: item.title,
	}));

/** Whether `pathname` is this page itself (not a page below it). */
export const isSectionPage = (page: SectionPage, pathname: string) =>
	pathname === page.href || (VIEWS[page.href]?.includes(pathname) ?? false);

/** The section `pathname` is a page of, for the tabs over its title. */
export const sectionAt = (pathname: string | null): NavSection | undefined =>
	pathname === null
		? undefined
		: SECTIONS.find((section) =>
				section.pages.some((page) => isSectionPage(page, pathname))
			);
