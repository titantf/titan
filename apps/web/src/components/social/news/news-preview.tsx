"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { type ReactNode, useMemo, useState } from "react";

import type { SampleFeedsState } from "@/components/admin/feeds/sample-feeds-source";
import { SettingsCard } from "@/components/core/setting-controls";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { ActivityFeed } from "@/components/social/feed";
import { firstTab, TAB_SCOPE } from "@/components/social/feed-tabs";
import {
	type NewsLinks,
	NewsLinksProvider,
} from "@/components/social/news/news-links";
import type { BotProfile } from "@/components/social/news/types";
import type { FeedPage } from "@/components/social/types";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { PreviewNav, type PreviewView, previewHref } from "./preview-nav";
import {
	createSampleApi,
	type SampleApi,
	type SampleOptions,
} from "./sample-api";
import { SAMPLE_VIEWER, TF2_BOT } from "./sample-news";
import { useSampleApi } from "./use-sample-api";
import "@/announce.css";

/*
 * One view shows per visit: the feed is in the page, the other three are
 * chunks of their own (still drawn by the server, so nothing pops in).
 */
const BotProfilePage = dynamic(() =>
	import("./bot-profile-page").then((m) => m.BotProfilePage)
);
const NewsSettings = dynamic(() =>
	import("@/components/social/news/news-settings").then((m) => m.NewsSettings)
);
const FeedsPreviewPage = dynamic(() =>
	import("@/components/admin/feeds/feeds-preview-page").then(
		(m) => m.FeedsPreviewPage
	)
);

const OPTIONS: Record<string, SampleOptions> = {
	hidden: { hideAll: true, signedIn: true },
	muted: { mutedBotIds: [TF2_BOT.id], signedIn: true },
	"no-news": { noNews: true, signedIn: true },
	"signed-out": { signedIn: false },
};

const TRY: Record<PreviewView, string[]> = {
	admin: [],
	feed: [
		"Open a news post's menu and mute its bot. Undo is in the toast.",
		"Pick News or Players in the filter menu at the top.",
		"Unfold the group of four news posts, then fold it again.",
		"Like a news post: no gems. Like a player's post: 1 gem, once.",
		"Reply under a news post.",
	],
	profile: [
		"Mute the bot, then look at the feed and the settings.",
		"The paused bot has no picture: it shows the drawn mark.",
	],
	settings: [],
};

/** Asks the sample directly, the way a server render would ask the API. */
const ask = <T,>(sample: SampleApi, path: string): T =>
	sample("GET", new URL(path, "http://sample.invalid"), {})?.body as T;

/**
 * The feed with its first page. The page is read once, when the view opens
 * (a state initialiser, so it is never a remembered copy): a mute made on
 * another view is already in it.
 */
function FeedView({
	sample,
	signedIn,
}: {
	sample: SampleApi;
	signedIn: boolean;
}) {
	const scope = TAB_SCOPE[firstTab(signedIn)];
	const [initial] = useState(() =>
		ask<FeedPage>(sample, `/api/social/feed?scope=${scope}`)
	);
	return (
		<ActivityFeed
			initial={initial}
			initialScope={scope}
			showComposer
			showScope
		/>
	);
}

function ProfileView({ sample, slug }: { sample: SampleApi; slug: string }) {
	const [initial] = useState(() =>
		ask<BotProfile>(sample, `/api/social/bots/${slug}`)
	);
	return <BotProfilePage initial={initial} slug={slug} />;
}

/** The feed column and the right column of the home page, without its data. */
function Columns({
	children,
	notes,
}: {
	children: ReactNode;
	notes: string[];
}) {
	return (
		<div className="flex md:px-2">
			<div className="relative min-w-0 flex-1">{children}</div>
			<aside className="hidden w-[380px] shrink-0 xl:block">
				<div className="sticky top-(--page-top) pr-4 pl-5">
					<div className="rounded-2xl bg-card p-4">
						<h2 className="font-bold text-[15px]">Try on this page</h2>
						<ul className="mt-2 list-disc space-y-1.5 pl-4 text-muted-foreground text-sm">
							{notes.map((note) => (
								<li key={note}>{note}</li>
							))}
						</ul>
						<p className="mt-3 text-muted-foreground text-xs">
							Sample data. Nothing is sent to the site, and a reload starts
							over.
						</p>
					</div>
				</div>
			</aside>
		</div>
	);
}

/**
 * The news bots design on sample data (dev preview, no API call): the feed
 * with bot posts, a bot's profile, the news settings and the admin page. One
 * sample is shared by the first three, so a mute made in the feed shows on
 * the profile and in the settings.
 */
export function NewsPreview({
	now,
	view,
	state,
	bot,
}: {
	/** The server's clock, so the server render and the browser match. */
	now: number;
	view: PreviewView;
	state: string;
	/** Slug of the bot whose profile shows. */
	bot: string;
}) {
	const options = OPTIONS[state] ?? { signedIn: true };
	const [sample] = useState(() => createSampleApi(now, options));
	const [client] = useState(() => {
		const queryClient = new QueryClient({
			defaultOptions: {
				queries: {
					refetchOnWindowFocus: false,
					retry: false,
					staleTime: 15_000,
				},
			},
		});
		queryClient.setQueryData(
			ME_QUERY_KEY,
			options.signedIn ? SAMPLE_VIEWER : null
		);
		return queryClient;
	});
	useSampleApi(sample);

	const links = useMemo<NewsLinks>(
		() => ({
			admin: previewHref({ state: "busy", view: "admin" }),
			bot: (slug) => previewHref({ bot: slug, state, view: "profile" }),
		}),
		[state]
	);
	let body: ReactNode;
	if (view === "feed") {
		body = (
			<Columns notes={TRY.feed}>
				<div className="px-4 pt-5 pb-3">
					<h1 className="font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
						Public activity
					</h1>
				</div>
				<FeedView sample={sample} signedIn={options.signedIn} />
			</Columns>
		);
	} else if (view === "profile") {
		body = (
			<Columns notes={TRY.profile}>
				<ProfileView key={bot} sample={sample} slug={bot} />
			</Columns>
		);
	} else if (view === "settings") {
		body = (
			<PageContainer className="max-w-3xl">
				<PageHeader
					description="What News settings in a news post's menu opens."
					title="News settings"
				/>
				<SettingsCard
					description="News bots post headlines from outside sites to the feed. They are marked News bot."
					id="news"
					title="News in the feed"
				>
					<NewsSettings />
				</SettingsCard>
			</PageContainer>
		);
	} else {
		body = (
			<PageContainer className="max-w-6xl">
				<PageHeader
					description="Outside RSS feeds. A news bot posts each new item to the feed, marked News bot."
					title="News feeds"
				/>
				<FeedsPreviewPage
					key={state}
					now={now}
					sample={state as SampleFeedsState}
				/>
			</PageContainer>
		);
	}

	return (
		<QueryClientProvider client={client}>
			<NewsLinksProvider value={links}>
				<PreviewNav bot={bot} state={state} view={view} />
				{body}
			</NewsLinksProvider>
		</QueryClientProvider>
	);
}
