import type { Metadata } from "next";
import dynamic from "next/dynamic";

import { Landing } from "@/components/landing/landing";
import { SITE_LANDING_READS } from "@/components/landing/site-reads";
import { RedPacketSlot } from "@/components/lunar-new-year/red-packet-slot";
import { JsonLd } from "@/components/seo/json-ld";
import { TitanBirthdaySlot } from "@/components/titan-birthday/titan-birthday-slot";
import type { PageQuery } from "@/lib/feed-query";
import { HOME_TITLE, pageMetadata } from "@/lib/seo";
import { HOME_DESCRIPTION, siteJsonLd } from "@/lib/seo-site";
import { getMe } from "@/lib/session";

export const metadata: Metadata = pageMetadata({
	description: HOME_DESCRIPTION,
	path: "/",
	title: { absolute: HOME_TITLE },
});

/**
 * In a chunk of its own: a visitor who is not signed in gets the landing page,
 * and should not download the widgets, chat and cards of the timeline (#1459).
 * No loading state, for the reason in components/social/feed-chunk.tsx.
 */
const HomeTimeline = dynamic(() =>
	import("@/components/social/home-timeline").then((m) => m.HomeTimeline)
);

/**
 * Home: the timeline when signed in, the landing page for everyone else. The
 * feed's other tabs have pages of their own (feed/[tab]).
 * Signed-in players reach the landing at /about. The Organization and
 * WebSite JSON-LD is on both, and so are Titan's birthday banner (10 to 16
 * November from 2027; `?titan-birthday=2027` previews it) and the Lunar New
 * Year red packet banner (6 to 20 February 2027, then each festival;
 * `?lunar-new-year=2027` previews it).
 */
export default async function HomePage({
	searchParams,
}: {
	searchParams: Promise<PageQuery>;
}) {
	const [me, query] = await Promise.all([getMe(), searchParams]);
	const now = Date.now();
	if (me) {
		return (
			<>
				<JsonLd data={siteJsonLd()} />
				<HomeTimeline now={now} query={query} tab="foryou" />
			</>
		);
	}
	return (
		<>
			<JsonLd data={siteJsonLd()} />
			<TitanBirthdaySlot now={now} signedIn={false} />
			<RedPacketSlot now={now} signedIn={false} />
			<Landing reads={SITE_LANDING_READS} />
		</>
	);
}
