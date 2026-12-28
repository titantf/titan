import { isFeedTab } from "@/components/social/feed-tabs";
import { collectionHref } from "@/config/collection-views";
import { CAREER_HREF, LEADERBOARD_CHILDREN } from "@/config/leaderboard-pages";
import {
	isProfileTab,
	PROFILE_TABS_ID,
	profileTabHref,
} from "@/config/profile-pages";

import type { AddressRule } from "./rule";

const LEADERBOARDS = "/leaderboards";

/** `couples` -> `/leaderboards/couples`, `missions` -> `/missions`: every board of the list. */
const BOARDS: Readonly<Record<string, string>> = Object.fromEntries(
	LEADERBOARD_CHILDREN.map(({ href }) => [
		href.slice(href.lastIndexOf("/") + 1),
		href,
	])
);

/**
 * `?tab=<board>` is a page below it. A region or country belongs to Career,
 * which was /leaderboards before the season (#2051): it stays in the query.
 */
const LEADERBOARD_TABS: AddressRule = {
	from: LEADERBOARDS,
	keys: ["tab"],
	to: (query) => {
		const tab = query.get("tab");
		if (tab && Object.hasOwn(BOARDS, tab)) {
			return BOARDS[tab] ?? LEADERBOARDS;
		}
		if (tab === "overall" || query.has("region") || query.has("country")) {
			return CAREER_HREF;
		}
		return tab === null ? null : LEADERBOARDS;
	},
};

const PROFILE = /^\/u\/[^/]+$/;
const FEED = /^\/(?:activity)?$/;
const COLLECTION = /^\/collection(?:\/(?!checklist$)[^/]+)?$/;
const PLAYER_INVENTORY = /^\/inventory\/\d{17}$/;
const PLAYER_COLLECTION = /^\/collection\/\d{17}(?:\/(?:checklist|pets))?$/;

/** `?tab=<tab>` and `?view=staff` of a profile are pages below it. */
const PROFILE_TABS: AddressRule = {
	from: PROFILE,
	keys: ["tab", "view"],
	to: (query, pathname) => {
		if (query.get("view") === "staff") {
			return `${pathname}/staff`;
		}
		const tab = query.get("tab");
		if (isProfileTab(tab) && tab !== "activity") {
			return `${pathname}/${tab}`;
		}
		return query.has("tab") || query.has("view") ? pathname : null;
	},
};

/**
 * A player's inventory and collection are tabs of their profile (#3638): the
 * old link opens there, below the header. An
 * old address with another kind of id is looked up by its own page
 * (lib/player-tab-redirect.ts).
 */
const INVENTORY_TAB: AddressRule = {
	from: PLAYER_INVENTORY,
	keys: [],
	to: (_query, pathname) =>
		profileTabHref(pathname.split("/")[2] ?? "", "inventory"),
};

const COLLECTION_TAB: AddressRule = {
	from: PLAYER_COLLECTION,
	keys: ["view"],
	to: (query, pathname) => {
		const [, , steamId = "", below] = pathname.split("/");
		const page = below
			? `${collectionHref("book", steamId)}/${below}`
			: collectionHref(
					query.get("view") === "checklist" ? "checklist" : "book",
					steamId
				);
		return `${page}#${PROFILE_TABS_ID}`;
	},
};

/** `?view=checklist` of a collection, yours or a player's, is a page below it. */
const COLLECTION_VIEWS: AddressRule = {
	from: COLLECTION,
	keys: ["view"],
	to: (query, pathname) => {
		if (!query.has("view")) {
			return null;
		}
		return query.get("view") === "checklist"
			? `${pathname}/checklist`
			: pathname;
	},
};

/** The home feed's `?tab=`, on Home and on /activity: `/feed/<tab>`. */
const FEED_TABS: AddressRule = {
	from: FEED,
	keys: ["tab"],
	to: (query, pathname) => {
		if (!query.has("tab")) {
			return null;
		}
		const tab = query.get("tab");
		return isFeedTab(tab) && tab !== "foryou" ? `/feed/${tab}` : pathname;
	},
};

/** Old addresses (#1637) of profiles, the collection book, the home feed and the leaderboards. */
export const PROFILE_ADDRESSES: readonly AddressRule[] = [
	LEADERBOARD_TABS,
	PROFILE_TABS,
	INVENTORY_TAB,
	COLLECTION_TAB,
	COLLECTION_VIEWS,
	FEED_TABS,
];
