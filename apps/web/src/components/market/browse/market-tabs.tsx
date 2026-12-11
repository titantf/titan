"use client";

import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
	ArrowLeftRightIcon,
	BoxIcon,
	StoreIcon,
	TentIcon,
	WalletCardsIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";

import { useOutpostOn } from "@/components/tf2/outpost/use-outpost-on";
import { formatNumber } from "@/lib/format";

import { MARKET_KEY } from "../use-market-action";
import type { MarketTab, MarketView } from "./filters";
import { marketViewQuery } from "./filters";
import { fetchPostsCount, POSTS_HREF } from "./market-api";

const PILL =
	"inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4";
const ACTIVE = "bg-foreground text-background";
const IDLE = "bg-tint text-foreground hover:bg-tint-strong";

/** A plain click switches in place; a modified click opens the link itself. */
const isPlainClick = (event: MouseEvent) =>
	event.button === 0 &&
	!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

function TabLink({
	tab,
	view,
	onTab,
	children,
}: {
	tab: MarketTab;
	view: MarketView;
	onTab: (tab: MarketTab) => void;
	children: ReactNode;
}) {
	const qs = marketViewQuery({ ...view, sell: "", tab });
	const active = view.tab === tab;
	return (
		<li>
			<Link
				aria-current={active ? "page" : undefined}
				className={cn(PILL, active ? ACTIVE : IDLE)}
				href={`/market${qs ? `?${qs}` : ""}` as Route}
				onClick={(event) => {
					if (isPlainClick(event)) {
						event.preventDefault();
						onTab(tab);
					}
				}}
				prefetch={false}
				scroll={false}
			>
				{children}
			</Link>
		</li>
	);
}

/**
 * The sections of the market as links: Listings, Mystery boxes, The Outpost
 * (TF2 items) and My market switch in place (each has its own address, so it
 * can be opened in a new tab or shared), Trade posts is the board's own page.
 * The Outpost shows only while the server has TF2 trading switched on. The
 * row scrolls sideways on a narrow phone.
 */
export function MarketTabs({
	view,
	onTab,
}: {
	view: MarketView;
	onTab: (tab: MarketTab) => void;
}) {
	// The trade post board's count: the link works without it.
	const posts = useQuery({
		queryFn: fetchPostsCount,
		queryKey: [...MARKET_KEY, "posts", "count"],
		retry: false,
		staleTime: 30_000,
	});
	const open = posts.data?.open ?? 0;
	// Kept while its answer loads only when the Outpost is the open tab.
	const outpostOn = useOutpostOn();
	const showOutpost =
		outpostOn === true || (outpostOn === undefined && view.tab === "tf2");
	return (
		<nav aria-label="Marketplace sections">
			<ul className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-1">
				<TabLink onTab={onTab} tab="listings" view={view}>
					<StoreIcon aria-hidden="true" />
					Listings
				</TabLink>
				<TabLink onTab={onTab} tab="mysteryboxes" view={view}>
					<BoxIcon aria-hidden="true" />
					Mystery boxes
				</TabLink>
				<li>
					<Link
						className={cn(PILL, IDLE)}
						href={POSTS_HREF as Route}
						prefetch={false}
						title="Trade post: open to offers. Listing: instant, fixed price."
					>
						<ArrowLeftRightIcon aria-hidden="true" />
						Trade posts
						{open > 0 ? (
							<span className="bg-background/70 rounded-full px-1.5 text-xs tabular-nums">
								{formatNumber(open)}
								<span className="sr-only"> open</span>
							</span>
						) : null}
					</Link>
				</li>
				{showOutpost ? (
					<TabLink onTab={onTab} tab="tf2" view={view}>
						<TentIcon aria-hidden="true" />
						The Outpost
					</TabLink>
				) : null}
				<TabLink onTab={onTab} tab="mine" view={view}>
					<WalletCardsIcon aria-hidden="true" />
					My market
				</TabLink>
			</ul>
		</nav>
	);
}
