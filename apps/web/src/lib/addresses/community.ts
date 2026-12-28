import { UPDATE_LABELS } from "@hype/contracts/updates-limits";

import { REGION_SLUGS } from "@/components/servers/utils";
import { EVENTS_PAGES } from "@/config/events-pages";
import { FORUM_FEEDS, type NavFeed } from "@/config/forum-pages";
import { TITLES_PAGES } from "@/config/titles-pages";
import {
	COLLECTIONS_PAGES,
	FAVOURITES_PAGES,
	VOTES_PAGES,
	WORKSHOP_PAGES,
} from "@/config/workshop-pages";

import { type AddressRule, pageByKey } from "./rule";

/** The forum, or one of its tags. */
const FORUM = /^\/forum(?:\/category\/[^/]+)?$/;

/** `?feed=top` of the forum or a tag; a feed it never had opens the overview. */
function forumFeed(query: URLSearchParams, pathname: string): string | null {
	const feed = query.get("feed");
	if (feed === null) {
		return null;
	}
	const slug = Object.hasOwn(FORUM_FEEDS, feed)
		? FORUM_FEEDS[feed as NavFeed].slug
		: null;
	return slug ? `${pathname}/${slug}` : pathname;
}

/**
 * `?type=blog` of the updates, from when one page listed every kind. A label
 * is a filter of the list and stays; the blog and the events have their own
 * pages, and every other kind is in the list now (#1962).
 */
function updatesOf(query: URLSearchParams): string | null {
	const type = query.get("type");
	if (type === null || UPDATE_LABELS.some(({ value }) => value === type)) {
		return null;
	}
	if (type === "blog") {
		return "/blog";
	}
	return type === "event" ? "/events" : "/updates";
}

/** `?mission=mvm_coaltown` of the MvM records, once at /leaderboards/missions. */
function missionRecords(query: URLSearchParams, pathname: string) {
	const mission = query.get("mission");
	return mission ? `${pathname}/${encodeURIComponent(mission)}` : null;
}

const ROUND = /^\d{1,10}$/;

/** `?round=57` of the lottery, in notifications sent until December 2026 (#3739). */
function lotteryRound(query: URLSearchParams): string | null {
	const round = query.get("round") ?? "";
	return ROUND.test(round) ? `/arcade/lottery/history?q=%23${round}` : null;
}

/** Old addresses (#1637) of news, votes, the workshop, events, titles, the forum, MvM records, the lottery and servers. */
export const COMMUNITY_ADDRESSES: readonly AddressRule[] = [
	{ from: "/updates", keys: ["type"], to: updatesOf },
	pageByKey(VOTES_PAGES.all.path, "scope", { mine: VOTES_PAGES.mine.path }),
	{
		// "By Me" alone is a page; the other scopes are filters of the list.
		from: WORKSHOP_PAGES.all.path,
		keys: ["scope"],
		to: (query) =>
			query.get("scope") === "mine" ? WORKSHOP_PAGES.mine.path : null,
	},
	pageByKey(COLLECTIONS_PAGES.all.path, "scope", {
		mine: COLLECTIONS_PAGES.mine.path,
	}),
	pageByKey(FAVOURITES_PAGES.submissions.path, "tab", {
		collections: FAVOURITES_PAGES.collections.path,
	}),
	pageByKey(EVENTS_PAGES.upcoming.path, "view", {
		past: EVENTS_PAGES.past.path,
	}),
	pageByKey(TITLES_PAGES.daily.path, "tab", {
		weekly: TITLES_PAGES.weekly.path,
	}),
	{ from: FORUM, keys: ["feed"], to: forumFeed },
	{
		from: "/missions",
		keys: ["mission", "map"],
		to: missionRecords,
	},
	{ from: "/arcade/lottery", keys: ["round"], to: lotteryRound },
	pageByKey(
		"/servers",
		"region",
		Object.fromEntries([...REGION_SLUGS].map((r) => [r, `/servers/${r}`]))
	),
];
