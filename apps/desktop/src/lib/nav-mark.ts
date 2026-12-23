// The counter of a sidebar row (#1559): what is new on its titan.tf page and
// on the pages under it, worked out by the website's own code.
import { NEWS_HREF } from "@hype/contracts/whats-new";
import { type Mark, sumMarks } from "@hype/site/lib/nav-marks";

import type { NavItem } from "./sidebar-items";

/** Pages the website lists by themselves and the launcher under one row. */
const ALSO: Readonly<Record<string, readonly string[]>> = {
	market: [NEWS_HREF.offers, NEWS_HREF.outpost],
};

export function markOf(item: NavItem, marks: ReadonlyMap<string, Mark>): Mark {
	const pages = [item, ...(item.children ?? [])].flatMap(({ id, site }) => [
		...(site ? [site] : []),
		...(ALSO[id] ?? []),
	]);
	return sumMarks(
		pages.map((href) => ({ href })),
		marks
	);
}
