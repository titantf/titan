import type { Metadata, Route } from "next";
import { notFound, redirect } from "next/navigation";

import { TimelineFeed } from "@/components/social/feed-chunk";
import {
	feedTab,
	firstTab,
	isFeedTab,
	tabHref,
} from "@/components/social/feed-tabs";
import { HomeTimeline } from "@/components/social/home-timeline";
import { Timeline } from "@/components/social/timeline";
import { FEED_PAGES } from "@/config/feed-pages";
import { type PageQuery, withQuery } from "@/lib/feed-query";
import { defaultImage, pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

interface Props {
	params: Promise<{ tab: string }>;
	searchParams: Promise<PageQuery>;
}

export async function generateMetadata({
	params,
}: Pick<Props, "params">): Promise<Metadata> {
	const { tab } = await params;
	if (!isFeedTab(tab)) {
		notFound();
	}
	const { about, personal, title } = FEED_PAGES[tab];
	return pageMetadata({
		description: about,
		image: defaultImage("/activity"),
		noindex: personal,
		// Signed out, as a search engine is, Trending is the feed's own page.
		path: tabHref(tab, false),
		title,
	});
}

/**
 * /feed/{tab}: the home feed open on one tab (#1637). The first tab lives at
 * the feed's own page, and a tab this viewer does not have opens that too.
 */
export default async function FeedTabPage({ params, searchParams }: Props) {
	const [{ tab }, me, query] = await Promise.all([
		params,
		getMe(),
		searchParams,
	]);
	if (!isFeedTab(tab)) {
		notFound();
	}
	const signedIn = Boolean(me);
	const first = firstTab(signedIn);
	if (tab === first || feedTab(tab, { guild: undefined, signedIn }) !== tab) {
		redirect(withQuery(tabHref(first, signedIn), query) as Route);
	}
	return signedIn ? (
		<HomeTimeline now={Date.now()} query={query} tab={tab} />
	) : (
		<Timeline Feed={TimelineFeed} query={query} tab={tab} variant="activity" />
	);
}
