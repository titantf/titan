// The home feed's tabs (#507): what each one reads, which ones a viewer gets
// and how the address names them. The server reads this too (timeline.tsx).
import type { FeedScope } from "./news/types";

export type FeedTab =
	"following" | "foryou" | "guild" | "news" | "players" | "recent" | "trending";

export const TAB_LABEL: Record<FeedTab, string> = {
	following: "Following",
	foryou: "For You",
	guild: "Guild",
	news: "News",
	players: "Players",
	recent: "Recent",
	trending: "Trending",
};

export const TAB_SCOPE: Record<FeedTab, FeedScope> = {
	following: "following",
	foryou: "foryou",
	guild: "guild",
	news: "news",
	players: "users",
	recent: "all",
	trending: "trending",
};

export interface TabViewer {
	/** In a guild. `undefined` while that is not known yet. */
	guild: boolean | undefined;
	signedIn: boolean;
}

/** Is this the name of a tab? */
export const isFeedTab = (value: unknown): value is FeedTab =>
	typeof value === "string" && Object.hasOwn(TAB_LABEL, value);

/** The tab the feed's own page shows. */
export const firstTab = (signedIn: boolean): FeedTab =>
	signedIn ? "foryou" : "trending";

export function tabsFor({ guild, signedIn }: TabViewer): FeedTab[] {
	if (!signedIn) {
		return ["trending", "recent"];
	}
	return ["foryou", "trending", "recent", ...(guild ? ["guild" as const] : [])];
}

/**
 * Recent and the pages that show a part of it (/feed/following, /feed/players,
 * /feed/news): links from before the filter (#1707).
 */
export const filtersFor = (signedIn: boolean): FeedTab[] => [
	"recent",
	...(signedIn ? ["following" as const] : []),
	"players",
	"news",
];

/**
 * The tab the address asks for, or the first one when this viewer does not
 * have it (signed out meanwhile, or no longer in a guild). The Guild tab
 * stays while the guild is not known yet.
 */
export function feedTab(asked: unknown, viewer: TabViewer): FeedTab {
	const guild = viewer.guild !== false;
	const offered = [
		...tabsFor({ ...viewer, guild }),
		...filtersFor(viewer.signedIn),
	];
	return offered.find((tab) => tab === asked) ?? firstTab(viewer.signedIn);
}

/**
 * Each tab's own page (#1637). The first one is the feed's page: Home, or
 * /activity signed out, where Home is the landing page.
 */
export function tabHref(tab: FeedTab, signedIn: boolean): string {
	if (tab === firstTab(signedIn)) {
		return signedIn ? "/" : "/activity";
	}
	return `/feed/${tab}`;
}

const TAB_PAGE = /^\/feed\/([^/]+)$/;

/** The tab named by a page's path; null on every page but a tab's own. */
export const tabAt = (pathname: string): string | null =>
	TAB_PAGE.exec(pathname)?.[1] ?? null;

/**
 * The pages of one feed: whose (a profile's SteamID64, or "all"), its scope
 * and its filter as text (#1707, `feedChoiceKey`).
 */
export const feedKey = (author: string, scope: string, filter: string) =>
	["social", "feed", author, scope, filter] as const;
