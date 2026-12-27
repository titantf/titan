import type { AdventState } from "@hype/contracts/advent";
import {
	cleanFeedChoice,
	type FeedChoice,
	feedChoiceKey,
	feedChoiceQuery,
	NO_FILTER,
} from "@hype/contracts/feed-kinds";
import { NAV_LAYOUT_PATH, type NavLayouts } from "@hype/contracts/nav-layout";
import { ArrowRightIcon, RssIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ComponentProps, ComponentType } from "react";

import { BirthdayBand } from "@/components/birthday/birthday-band";
import type { HomeResponse } from "@/components/core/types";
import { HomeWidgetsProvider } from "@/components/home-widgets/home-widgets-provider";
import { HomePanelDrawer } from "@/components/home-widgets/widget-drawer";
import { SeasonalSeparator } from "@/components/seasonal/seasonal-separator";
import type { BrowserResponse } from "@/components/servers/types";
import { PageHeader } from "@/components/site/page-header";
import type { ActivityFeed } from "@/components/social/feed";
import { linkedChoice, narrowedChoice } from "@/components/social/feed-choice";
import { type FeedTab, TAB_SCOPE } from "@/components/social/feed-tabs";
import type { FeedPage, HomePanel } from "@/components/social/types";
import { MoreMessages } from "@/i18n/provider";
import { messagesFor } from "@/i18n/server";
import { type Translate, translate } from "@/i18n/translate";
import { apiGet, apiGetOrNull } from "@/lib/api";
import { type PageQuery, queryParams } from "@/lib/feed-query";
import { getLegendsHunt } from "@/lib/legends-hunt";
import { getMapWeek } from "@/lib/map-week";
import { HOME_TITLE, TITLE_SUFFIX } from "@/lib/seo";
import { getMe } from "@/lib/session";
import { FeedTitle } from "./feed-title";
import { HomeComposer } from "./home-composer-chunk";
import { HomeRail } from "./home-rail";

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
	try {
		return await fn();
	} catch {
		return null;
	}
}

/**
 * The feed's first page and the filter it was read with (#1707): the link's,
 * else the one saved on the account. A link that asks for whose posts means
 * nothing to a signed-out visitor.
 */
async function readFeed(
	tab: FeedTab,
	query: URLSearchParams,
	signedIn: boolean
) {
	const row = signedIn
		? await safe(() => apiGet<FeedChoice>("/api/social/feed/filter"))
		: null;
	const saved = row ? cleanFeedChoice(row) : undefined;
	const wanted = linkedChoice(query) ?? saved ?? NO_FILTER;
	const choice: FeedChoice = signedIn
		? wanted
		: { ...wanted, from: "everyone" };
	const asked = narrowedChoice(tab) ? NO_FILTER : choice;
	const initial = await safe(() =>
		apiGet<FeedPage>("/api/social/feed", {
			...feedChoiceQuery(asked),
			limit: 25,
			scope: TAB_SCOPE[tab],
		})
	);
	return { filter: feedChoiceKey(asked), initial: initial ?? undefined, saved };
}

/**
 * The timeline: public feed in the middle column, the player's widgets
 * (#927, components/home-widgets) and the community numbers in the right
 * column (from `xl`). Below `xl` that column is hidden: a floating button in
 * the bottom right corner opens the whole of it in a drawer (#760, #1383), and
 * none of its cards stand above the feed. `/` (signed in) and
 * `/activity` share it, both titled Home, and so do the pages of the feed's
 * other tabs (`/feed/<tab>`). Signed-out visitors of `/` get the
 * landing page instead (components/landing); `/activity` is their way to the feed.
 * `Feed` is TimelineFeed (./feed-chunk): on `/`, where signed-out visitors
 * get the landing and should not download the feed, and on `/activity` and
 * `/feed/<tab>`, to keep the page under its size limit.
 */
export async function Timeline({
	Feed,
	query,
	tab,
	variant,
}: {
	Feed: ComponentType<ComponentProps<typeof ActivityFeed>>;
	/** The page's own query: a shared link carries its filter there. */
	query: PageQuery;
	/** The feed's tab to start with; the address decides after that. */
	tab: FeedTab;
	variant: "home" | "activity";
}) {
	const me = await getMe();
	const [nav, texts] = await Promise.all([
		messagesFor("nav"),
		messagesFor("home"),
	]);
	const t: Translate = (text, values) =>
		translate({ ...nav, ...texts }, text, values);
	const [home, feed, panel, servers, advent, hunt, mapWeek, layouts] =
		await Promise.all([
			apiGetOrNull<HomeResponse>("/api/core/home"),
			readFeed(tab, queryParams(query), Boolean(me)),
			safe(() => apiGet<HomePanel>("/api/social/home")),
			safe(() => apiGet<BrowserResponse>("/api/servers")),
			safe(() => apiGet<AdventState>("/api/advent")),
			getLegendsHunt(),
			getMapWeek(),
			// The widget layout saved on the account (the sidebar's read, #849).
			me ? safe(() => apiGet<NavLayouts>(NAV_LAYOUT_PATH)) : null,
		]);
	// `nowMs`: the request's clock, for the hunt strip's "wakes in".
	const seed = { advent, hunt, mapWeek, nowMs: Date.now(), panel, servers };

	// The right column, in the aside from `xl` and in the drawer below.
	// The mini chat is one of its widgets (#1334); in the drawer it is a short
	// card that opens /chat (a 440px chat does not fit the half-height drawer).
	const rail = (roomy: boolean) => (
		<HomeRail
			announcements={variant}
			home={home}
			roomy={roomy}
			seed={seed}
			signedIn={Boolean(me)}
		/>
	);

	const heading = (
		<PageHeader
			actions={
				<a
					className="inline-flex items-center gap-1.5 self-center rounded-full px-3 py-1 font-semibold text-muted-foreground text-sm outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
					href="/api/social/rss/activity"
				>
					<RssIcon aria-hidden="true" className="size-4" /> RSS
				</a>
			}
			className="px-4 pb-3"
			title={t("Home")}
		/>
	);

	return (
		<MoreMessages messages={texts}>
			<HomeWidgetsProvider
				initial={layouts?.home ?? null}
				signedIn={Boolean(me)}
			>
				<FeedTitle
					first={variant === "home" ? HOME_TITLE : `Home · ${TITLE_SUFFIX}`}
				/>
				<div className="flex md:px-2" data-quiet-narrow="">
					{/* The page comes in from the top: without this width the feed took
				    the panel's room until the panel was in, and then moved (#1459). */}
					<div className="relative min-w-0 flex-1 xl:max-w-[calc(100%-380px)]">
						{variant === "home" ? (
							// The string starts after the title, so no bulb hangs on "Home",
							// and hangs from the top of the window, above the page gap.
							<SeasonalSeparator
								className="left-48 hidden lg:block"
								drift={false}
								edge="top"
								pageTop
							/>
						) : null}
						{heading}
						{/* Hidden from xl, where the column itself shows. The quiet look has
				    no right column, so there the button stays on every width. */}
						<HomePanelDrawer className="xl:hidden">
							{rail(true)}
						</HomePanelDrawer>
						{home?.viewer?.needsSetup ? (
							<Link
								className="group mx-4 mb-2 flex items-center justify-between gap-3 rounded-2xl bg-brand/10 px-4 py-3 outline-none transition-colors hover:bg-brand/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
								href={"/setup" as Route}
							>
								<span>
									<span className="block font-bold text-[15px]">
										{t("Welcome to the new site")}
									</span>
									<span className="block text-muted-foreground text-sm">
										{t(
											"Take a quick tour of what changed and set up your profile."
										)}
									</span>
								</span>
								<span className="inline-flex shrink-0 items-center gap-1 font-bold text-brand-text text-sm">
									{t("Get started")}
									<ArrowRightIcon
										aria-hidden="true"
										className="size-4 transition-transform group-hover:translate-x-0.5"
									/>
								</span>
							</Link>
						) : null}
						{variant === "home" ? (
							<BirthdayBand
								birthdays={home?.birthdays}
								viewer={
									me && home?.viewer
										? {
												birthday: home.viewer.birthday,
												name: me.profile?.name || me.user.name,
												steamId: me.user.steamId,
											}
										: null
								}
							/>
						) : null}
						<Feed
							composer={HomeComposer}
							initial={feed.initial}
							initialFilter={feed.filter}
							initialScope={TAB_SCOPE[tab]}
							savedFilter={feed.saved}
							showComposer
							showScope
						/>
					</div>
					<aside
						className="hidden w-[380px] shrink-0 xl:block"
						data-side-panel=""
					>
						<div className="sticky top-(--page-top) max-h-[calc(100svh-var(--page-top))] overflow-y-auto overscroll-contain pr-1.5 pl-5 [scrollbar-gutter:stable]">
							{rail(false)}
						</div>
					</aside>
				</div>
			</HomeWidgetsProvider>
		</MoreMessages>
	);
}
