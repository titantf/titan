import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { NewsPreview } from "@/components/social/news/news-preview";
import type { PreviewView } from "@/components/social/news/preview-nav";
import { PREVIEW_STATES } from "@/components/social/news/preview-nav";
import { SAMPLE_BOTS, TF2_BOT } from "@/components/social/news/sample-news";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "News bots preview",
};

const VIEWS: PreviewView[] = ["feed", "profile", "settings", "admin"];
const MINUTE_MS = 60_000;

/**
 * Dev only: news bots in the Activity feed on sample data (no API call), for
 * screenshots and design review. `?view=` picks the feed, a bot's profile,
 * the news settings or the admin page; `?state=` one of its states;
 * `?bot=` the profile's bot. Production answers 404.
 */
export default async function RssBotsPreviewPage({
	searchParams,
}: {
	searchParams: Promise<{ bot?: string; state?: string; view?: string }>;
}) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const params = await searchParams;
	const view = VIEWS.find((v) => v === params.view) ?? "feed";
	const state =
		PREVIEW_STATES[view].find((s) => s.state === params.state)?.state ?? "busy";
	const bot =
		SAMPLE_BOTS.find((b) => b.slug === params.bot)?.slug ?? TF2_BOT.slug;
	// One clock for the server render and the browser, so both draw the same.
	const now = Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
	return (
		<NewsPreview bot={bot} key={state} now={now} state={state} view={view} />
	);
}
