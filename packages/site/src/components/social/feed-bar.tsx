"use client";

// The bar over the home feed: its tabs, its filter (#1707) and the refresh
// button. A profile's feed has none: its tab already names it (#1638).
import { feedChoiceCount } from "@hype/contracts/feed-kinds";
import { Button } from "@hype/ui/components/button";
import {
	Tabs,
	TabsList,
	TabsScroller,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { ListFilterIcon, RefreshCwIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { lazy, type ReactNode } from "react";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { SpinSettle } from "@/components/core/micro/spin-settle";
import { narrowedChoice } from "./feed-choice";
import { type FeedTab, TAB_LABEL } from "./feed-tabs";
import type { FeedFilterState } from "./use-feed-filter";
import type { useFeedTab } from "./use-feed-tab";
import "./feed-bar.css";

/* The filter's popover (a drawer on phones) is a chunk of its own. */
const loadFilter = () => import("./feed-filter-menu");
const FeedFilterMenu = lazy(() =>
	loadFilter().then((m) => ({ default: m.FeedFilterMenu }))
);
const preloadFilter = preloadChunk(loadFilter);

/** Following, Players and News are Recent, narrowed. */
const isFiltered = (tab: FeedTab) => narrowedChoice(tab) !== null;

/**
 * Line tabs, the same as the profile's: the chosen one is underlined. Closer
 * together on a phone, so all four fit; a narrower one scrolls sideways.
 */
function FeedTabs({
	onTab,
	tab,
	tabs,
}: {
	onTab: (tab: FeedTab) => void;
	tab: FeedTab;
	tabs: FeedTab[];
}) {
	const filtered = isFiltered(tab);
	return (
		<Tabs
			className="min-w-0 flex-1"
			onValueChange={(next) => onTab(next as FeedTab)}
			value={filtered ? "recent" : tab}
		>
			<TabsScroller>
				<TabsList
					aria-label="Show in the feed"
					className="w-full min-w-max group-data-horizontal/tabs:h-11"
					data-quiet-tabs=""
					variant="line"
				>
					{tabs.map((value) => (
						<TabsTrigger
							className="px-1.5 text-sm data-active:font-bold md:px-2.5 md:text-[15px]"
							key={value}
							// Already underlined: a press shows all of Recent again.
							onClick={
								filtered && value === "recent"
									? () => onTab("recent")
									: undefined
							}
							value={value}
						>
							{TAB_LABEL[value]}
						</TabsTrigger>
					))}
				</TabsList>
			</TabsScroller>
		</Tabs>
	);
}

function FeedFilter({
	filter,
	guildless,
	signedIn,
}: {
	filter: FeedFilterState;
	guildless: boolean;
	signedIn: boolean;
}) {
	const count = feedChoiceCount(filter.choice);
	const trigger = (
		<Button
			aria-label={count ? `Filter posts: ${count} on` : "Filter posts"}
			className="shrink-0 rounded-full tabular-nums"
			size={count ? "default" : "icon"}
			variant={count ? "secondary" : "ghost"}
		>
			<ListFilterIcon />
			{count || null}
		</Button>
	);
	return (
		<LazyMenu
			haspopup="dialog"
			popup={
				<FeedFilterMenu
					filter={filter}
					findGuild={guildless}
					signedIn={signedIn}
					trigger={trigger}
				/>
			}
			preload={preloadFilter}
			trigger={trigger}
		/>
	);
}

/** For a player without a guild. On phones it is in the filter's drawer. */
function FindGuild() {
	return (
		<Link
			className="shrink-0 rounded-full px-3 py-1.5 font-semibold text-brand-text text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring max-md:hidden"
			href={"/guilds/discover" as Route}
		>
			Find a guild
		</Link>
	);
}

/**
 * The home feed's tabs and filter. Sticky: no bar sits above it on titan.tf;
 * the launcher's page title does (`--feed-top`).
 */
export function HomeFeedBar({
	children,
	filter,
	home,
}: {
	/** The refresh button. */
	children: ReactNode;
	filter: FeedFilterState;
	home: ReturnType<typeof useFeedTab>;
}) {
	const { guildless, ready, setTab, signedIn, tab, tabs } = home;
	return (
		<div className="feed-bar sticky top-[var(--feed-top,0px)] z-10 flex items-center gap-1 bg-background/85 py-2 pr-2 pl-4 backdrop-blur">
			{ready ? (
				<>
					<FeedTabs onTab={setTab} tab={tab} tabs={tabs} />
					{guildless ? <FindGuild /> : null}
					<FeedFilter
						filter={filter}
						guildless={guildless}
						signedIn={signedIn}
					/>
				</>
			) : (
				<span className="h-11 flex-1" />
			)}
			{children}
		</div>
	);
}

export function RefreshButton({
	fetching,
	onRefresh,
}: {
	fetching: boolean;
	onRefresh: () => void;
}) {
	return (
		<Button
			aria-busy={fetching}
			aria-label="Refresh"
			className="rounded-full"
			// Not disabled while loading, so the turning icon isn't dimmed.
			onClick={() => {
				if (!fetching) {
					onRefresh();
				}
			}}
			size="icon"
			variant="ghost"
		>
			<SpinSettle className="size-4" spinning={fetching}>
				<RefreshCwIcon />
			</SpinSettle>
		</Button>
	);
}
