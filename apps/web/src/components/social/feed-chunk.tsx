"use client";

import dynamic from "next/dynamic";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import "@/announce.css";

/**
 * The feed's place while its chunk or its first posts (./late-tabs) load. On a
 * phone it is a whole screen high, as every tab's: a profile's side column
 * stands under it, and the posts pushed it away from a quick reader (#5182).
 */
export function FeedLoading() {
	return (
		<LoadingPart label="Loading the feed" loading>
			<div className="h-96 rounded-md max-lg:h-svh" {...SKULLET_BLOCK} />
		</LoadingPart>
	);
}

/**
 * ActivityFeed (components/social/feed) as a chunk of its own, for a page
 * where the feed is one of the things it may show: a profile (the Activity tab
 * of several). It still renders on the server, and the chunk is preloaded with
 * the page when the feed is on it.
 */
export const ActivityFeedChunk = dynamic(
	() => import("@/components/social/feed").then((m) => m.ActivityFeed),
	{ loading: FeedLoading }
);

/** Loads the chunk ahead of the posts; when it fails, the feed says so. */
export const warmFeed = () => {
	import("@/components/social/feed").catch(() => undefined);
};

/**
 * The same chunk for a page that is the feed (./timeline: `/`, `/activity` and
 * `/feed/<tab>`), with no loading state on purpose. A loading state puts a
 * Suspense boundary around the feed, and React sends a finished boundary over
 * 12.8 KB after the rest of the page, hidden, and shows it a moment later: the
 * posts came about a second after the title on a slow phone (#1459).
 */
export const TimelineFeed = dynamic(() =>
	import("@/components/social/feed").then((m) => m.ActivityFeed)
);
