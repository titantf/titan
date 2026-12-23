"use client";

// The bar over the feed: the home feed's tabs (or the "Posts" heading), the
// filter of Recent and the refresh button.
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
import { type FeedTab, filtersFor, TAB_LABEL } from "./feed-tabs";
import type { useFeedTab } from "./use-feed-tab";

/* The filter's menu (a drawer on phones) is a chunk of its own. */
const loadFilter = () => import("./feed-filter-menu");
const FeedFilterMenu = lazy(() =>
	loadFilter().then((m) => ({ default: m.FeedFilterMenu }))
);
const preloadFilter = preloadChunk(loadFilter);

/** Following, Players and News are Recent, narrowed. */
const isFiltered = (tab: FeedTab) =>
	tab !== "recent" && filtersFor(true).includes(tab);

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
	guildless,
	onTab,
	signedIn,
	tab,
}: {
	guildless: boolean;
	onTab: (tab: FeedTab) => void;
	signedIn: boolean;
	tab: FeedTab;
}) {
	const label = isFiltered(tab) ? TAB_LABEL[tab] : null;
	const trigger = (
		<Button
			aria-label={label ? `Filter posts: ${label}` : "Filter posts"}
			className="shrink-0 rounded-full"
			size={label ? "default" : "icon"}
			variant={label ? "secondary" : "ghost"}
		>
			<ListFilterIcon />
			{label}
		</Button>
	);
	return (
		<LazyMenu
			popup={
				<FeedFilterMenu
					filters={filtersFor(signedIn)}
					findGuild={guildless}
					onPick={onTab}
					trigger={trigger}
					value={tab}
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

/** The home feed's tabs and filter. Sticky: no bar sits above it. */
export function HomeFeedBar({
	children,
	home,
}: {
	/** The refresh button. */
	children: ReactNode;
	home: ReturnType<typeof useFeedTab>;
}) {
	const { guildless, ready, setTab, signedIn, tab, tabs } = home;
	return (
		<div className="sticky top-0 z-10 flex items-center gap-1 bg-background/85 py-2 pr-2 pl-4 backdrop-blur">
			{ready ? (
				<>
					<FeedTabs onTab={setTab} tab={tab} tabs={tabs} />
					{guildless ? <FindGuild /> : null}
					<FeedFilter
						guildless={guildless}
						onTab={setTab}
						signedIn={signedIn}
						tab={tab}
					/>
				</>
			) : (
				<span className="h-11 flex-1" />
			)}
			{children}
		</div>
	);
}

/** A profile's posts: no tabs. */
export function PostsBar({ children }: { children: ReactNode }) {
	return (
		<div className="flex items-center gap-1 py-2 pr-2 pl-4">
			<span className="flex h-11 flex-1 items-center font-bold text-[15px]">
				Posts
			</span>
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
