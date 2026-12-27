// What a menu row says about new things (titan#2914): the word "New" on the row
// that is new itself, and a dot on the rows that lead there. React-free
// (dates.test.ts).

import {
	badgeOfPage,
	inSection,
	type NewBadgeMark,
	rowsBelow,
} from "./registry";

/** A row of a menu and the pages under it that this viewer may open. */
export interface TrailRow {
	href: string;
	pages?: readonly TrailRow[];
}

/** `itself`: the word "New". `inside`: a dot, something under it is new. */
export type NewIn = "inside" | "itself" | null;

const SETTINGS = "/settings";

const hrefsOf = (pages: readonly TrailRow[]): string[] =>
	pages.flatMap((page) => [page.href, ...hrefsOf(page.pages ?? [])]);

/**
 * What the badges `ids` make of a menu row. Settings are no pages of a menu:
 * the word goes on their page and on the submenu it is in, all the way to the
 * row of the setting. `head` is off for a submenu, which has no page of its own.
 */
export function newIn(
	{ href, pages = [] }: TrailRow,
	ids: ReadonlySet<string>,
	head = true
): NewIn {
	const isNew = (marks: readonly NewBadgeMark[]) =>
		marks.some(({ id }) => ids.has(id));
	const isNewPage = (page: string) => ids.has(badgeOfPage(page) ?? "");
	if (head && isNewPage(href)) {
		return "itself";
	}
	const below = hrefsOf(pages);
	const all = head ? [href, ...below] : below;
	if (all.some((at) => inSection(at, SETTINGS) && isNew(rowsBelow(at)))) {
		return "itself";
	}
	return below.some(isNewPage) || all.some((at) => isNew(rowsBelow(at)))
		? "inside"
		: null;
}
