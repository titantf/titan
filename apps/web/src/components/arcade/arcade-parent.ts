import { navGroups } from "@/config/nav";

/** The Arcade hub; every page under it goes back up one level. */
export const ARCADE_HREF = "/arcade";

export interface ArcadeParent {
	href: string;
	label: string;
}

/** Page names by path, from the sidebar (Arcade and its games). */
const NAV_NAMES: ReadonlyMap<string, string> = new Map(
	navGroups.flatMap((group) =>
		group.items.flatMap((item) => [
			[item.href, item.title] as const,
			...(item.children ?? []).map(
				(child) => [child.href, child.title] as const
			),
		])
	)
);

/** Names for arcade pages the sidebar does not list. */
const EXTRA_NAMES: Readonly<Record<string, string>> = {
	climb: "The Climb",
};

const WORD_SPLIT = /[-_]+/u;
const QUERY_OR_HASH = /[?#]/u;
const TRAILING_SLASHES = /\/+$/u;

function nameOfSegment(segment: string): string {
	const words = decodeURIComponent(segment).split(WORD_SPLIT).filter(Boolean);
	return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/** The name a page at `href` goes by: the sidebar's, else one from its path. */
export function arcadePageName(
	href: string,
	names: ReadonlyMap<string, string> = NAV_NAMES
): string {
	const named = names.get(href);
	if (named) {
		return named;
	}
	const segment = href.slice(href.lastIndexOf("/") + 1);
	return EXTRA_NAMES[segment] ?? nameOfSegment(segment);
}

/**
 * Where "Back" goes from an arcade page: one level up the route, so a game's
 * history or round goes back to the game and a game goes back to the Arcade.
 * Null on the Arcade itself and outside it. New games need nothing here.
 */
export function arcadeParent(
	pathname: string,
	names: ReadonlyMap<string, string> = NAV_NAMES
): ArcadeParent | null {
	const path =
		pathname.split(QUERY_OR_HASH)[0]?.replace(TRAILING_SLASHES, "") ?? "";
	if (!path.startsWith(`${ARCADE_HREF}/`)) {
		return null;
	}
	const href = path.slice(0, path.lastIndexOf("/"));
	return { href, label: arcadePageName(href, names) };
}
