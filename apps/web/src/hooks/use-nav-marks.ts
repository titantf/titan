"use client";

import { pruneTree } from "@/components/site/nav-flyout-model";
import { isNavVisible } from "@/config/nav";
import type { NavChild, NavEntry } from "@/config/nav-types";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { useNews } from "@/hooks/use-news";
import { type Mark, marksByHref, sumMarks } from "@/lib/nav-marks";
import { viewerOf } from "@/lib/staff-role";

/**
 * The counter of sidebar entries (#1559): one entry's own and its pages', or
 * the sum of several. Pages this viewer cannot open do not count.
 */
export function useNavMarks(): (
	entries: readonly (NavChild | NavEntry)[]
) => Mark {
	const { data: me } = useMe();
	const flags = useFlags();
	const news = useNews();
	const viewer = viewerOf(me);
	const marks = marksByHref(news, me?.newItems ?? 0);
	const pages = (list: NavChild[] | undefined) =>
		pruneTree(
			list ?? [],
			(page) => !page.paletteOnly && isNavVisible(page, viewer, flags)
		);
	return (entries) =>
		sumMarks(
			entries.map((entry) => ({
				children: "children" in entry ? pages(entry.children) : [],
				href: entry.href,
				pages: "pages" in entry ? pages(entry.pages) : [],
			})),
			marks
		);
}
