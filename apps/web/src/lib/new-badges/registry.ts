// Every "New" badge of the site (titan#2914). One is made from each date: of a
// page in config/page-dates.ts, of a setting in setting-rows.ts (packages/site,
// with the rules that Titan Desktop has too). So a page or setting that is
// added with its date has its badge, on its own row and on the way there, and
// loses it by itself: once this viewer saw it, or after 30 days. `<NewBadge>`
// (components/site/new-badge.tsx) draws them all.

import { PAGE_DATES } from "@/config/page-dates";
import { isNewAt, rowId } from "@/lib/new-badges/rules";
import { DATED_ROWS } from "@/lib/new-badges/setting-rows";

export interface NewBadgeMark {
	/** A setting: the id of its row's element, or of its card. */
	anchor?: string;
	/** A setting: the page that shows it. */
	at?: string;
	/** A page: its address in the menus. */
	href?: string;
	/** What is saved per viewer, so it never changes. */
	id: string;
	/** A page: opening this address, or one below it, clears the badge. */
	opens?: string;
	/** The day it went live (UTC). */
	since: string;
}

/** The badges from before the dates: their ids are saved on accounts. */
const FIRST_IDS: Readonly<Record<string, string>> = {
	"/arcade": "arcade",
	"/arcade/farm": "titan-farm",
	"/guilds": "guilds",
	"/studio/film": "studio",
};

/** Menu rows that open the first page of a section, not its root. */
const SECTION_OF: Readonly<Record<string, string>> = {
	"/studio/film": "/studio",
};

const pageId = (href: string) =>
	FIRST_IDS[href] ?? `p-${href.slice(1).replaceAll("/", "-")}`;

export const NEW_BADGES: readonly NewBadgeMark[] = [
	...Object.entries(PAGE_DATES as Record<string, readonly string[]>).flatMap(
		([since, hrefs]) =>
			hrefs.map((href) => ({
				href,
				id: pageId(href),
				opens: SECTION_OF[href] ?? href,
				since,
			}))
	),
	...DATED_ROWS.map((row) => ({ ...row, id: rowId(row.anchor) })),
];

const PAGES = new Map(
	NEW_BADGES.flatMap((mark) => (mark.href ? [[mark.href, mark] as const] : []))
);
const ROWS = new Map(
	NEW_BADGES.flatMap((mark) =>
		mark.anchor ? [[mark.anchor, mark] as const] : []
	)
);

/** The badge of the page at `href`, if it has a date. */
export const badgeOfPage = (href: string) => PAGES.get(href)?.id;

/** The badge of the setting whose row or card has this element id. */
export const badgeOfRow = (anchor: string) => ROWS.get(anchor)?.id;

/** Whether `pathname` is `href` or a page below it. */
export const inSection = (pathname: string, href: string) =>
	pathname === href || pathname.startsWith(`${href}/`);

/** The settings shown on the page `href` or below it. */
export const rowsBelow = (href: string): NewBadgeMark[] =>
	NEW_BADGES.filter(({ at }) => at !== undefined && inSection(at, href));

/** The settings shown on exactly the page `href`. */
export const rowsAt = (href: string): NewBadgeMark[] =>
	NEW_BADGES.filter(({ at }) => at === href);

/**
 * The badges that opening `pathname` clears: those of every section the page
 * is in (the farm page is in Titan Farm and in the Arcade). A setting is not
 * among them: it clears once its row was on the screen.
 */
export function badgesOpenedBy(pathname: string): string[] {
	return NEW_BADGES.filter(
		({ opens }) => opens !== undefined && inSection(pathname, opens)
	).map(({ id }) => id);
}

/**
 * The badges that are new at `now` for a viewer who is here since `start`
 * (`isNewAt` in rules.ts).
 */
export function newBadgesAt(start: number, now: number): NewBadgeMark[] {
	return NEW_BADGES.filter(({ since }) => isNewAt(since, start, now));
}
