/**
 * The site's pages as search results (#819): every entry of the menu's
 * catalog the viewer can open, by its name and its other words, on the same
 * scale as what the server finds. The search menu and /search read it.
 */
import {
	type FoldedName,
	foldName,
	rankByName,
} from "@hype/contracts/search-rank";
import type { LucideIcon } from "lucide-react";

import { isNavVisible, navGroups } from "@/config/nav";
import { navKeywords } from "@/config/nav-keywords";
import type { NavFlags } from "@/config/nav-rules";
import type { NavVisibility } from "@/config/nav-types";

export interface PageResult {
	/** The page it sits under ("Market"); none for a main one. */
	description?: string;
	/** Not a route of this app: opened as a link (lib/open-nav-href.ts). */
	external: boolean;
	href: string;
	icon: LucideIcon;
	id: string;
	score: number;
	title: string;
}

interface SitePage extends NavVisibility {
	external: boolean;
	folded: FoldedName;
	href: string;
	icon: LucideIcon;
	parent?: string;
	title: string;
}

interface Listed extends NavVisibility {
	children?: readonly Listed[];
	external?: boolean;
	href: string;
	longTitle?: string;
	pages?: readonly Listed[];
	title: string;
}

function flatten(
	entry: Listed,
	icon: LucideIcon,
	parent?: SitePage
): SitePage[] {
	// A tab named "Guild" on its own page reads "Guild contracts" in a list,
	// so it never beats the page of that name. The short word still finds it.
	const title = entry.longTitle ?? entry.title;
	const known = navKeywords(entry.href);
	const words = entry.longTitle ? [entry.title, ...(known ?? [])] : known;
	const page: SitePage = {
		// A page under an 18+ one is no less so.
		adultOnly: entry.adultOnly ?? parent?.adultOnly,
		auth: entry.auth,
		external: entry.external === true,
		flag: entry.flag ?? parent?.flag,
		folded: foldName(title, words),
		href: entry.href,
		icon,
		minRole: entry.minRole,
		parent: parent?.title,
		signedOut: entry.signedOut,
		title,
	};
	return [
		page,
		...[...(entry.children ?? []), ...(entry.pages ?? [])].flatMap((child) =>
			flatten(child, icon, page)
		),
	];
}

let all: SitePage[] | null = null;

/** Every page of the catalog once, in the menu's order. */
function sitePages(): SitePage[] {
	if (!all) {
		const seen = new Set<string>();
		all = navGroups
			.flatMap((group) => group.items.flatMap((i) => flatten(i, i.icon)))
			.filter((page) => {
				const first = !seen.has(page.href);
				seen.add(page.href);
				return first;
			});
	}
	return all;
}

/** Pages listed for one search. */
export const PAGE_RESULTS_MAX = 6;

/** The pages this viewer can open that fit the words, best first. */
export function pageResults(
	query: string,
	viewer: { role?: string | null } | null | undefined,
	flags?: NavFlags,
	limit = PAGE_RESULTS_MAX
): PageResult[] {
	const open = sitePages().filter((page) => isNavVisible(page, viewer, flags));
	return rankByName(open, query, (page) => page.folded, limit).map(
		({ row, score }) => ({
			description: row.parent,
			external: row.external,
			href: row.href,
			icon: row.icon,
			id: row.href,
			score,
			title: row.title,
		})
	);
}
