import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";

import { TimelineFeed } from "@/components/social/feed-chunk";
import { Timeline } from "@/components/social/timeline";
import { type PageQuery, withQuery } from "@/lib/feed-query";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = pageMetadata({
	description: "Posts, events and announcements from the community.",
	path: "/activity",
	title: "Home",
});

/**
 * The feed is Home. Signed in, `/` already shows it, so this sends you there.
 * Signed out, `/` is the landing page, so the feed stays reachable here (the
 * landing's "See what people post" link, old /posts links, the RSS page). Its
 * other tabs have pages of their own (feed/[tab]). A shared filter (#1707)
 * goes along.
 */
export default async function ActivityPage({
	searchParams,
}: {
	searchParams: Promise<PageQuery>;
}) {
	const [me, query] = await Promise.all([getMe(), searchParams]);
	if (me) {
		redirect(withQuery("/", query) as Route);
	}
	return (
		<Timeline
			Feed={TimelineFeed}
			query={query}
			tab="trending"
			variant="activity"
		/>
	);
}
