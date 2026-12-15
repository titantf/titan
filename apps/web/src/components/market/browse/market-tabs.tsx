"use client";

import { useQuery } from "@tanstack/react-query";

import { Num } from "@/components/core/num";
import {
	SubNav,
	SubNavCount,
	type SubNavItem,
} from "@/components/site/sub-nav";
import { useOutpostOn } from "@/components/tf2/outpost/use-outpost-on";

import { MARKET_KEY } from "../use-market-action";
import { type MarketTab, type MarketView, marketViewQuery } from "./filters";
import { fetchPostsCount, POSTS_HREF } from "./market-api";

/** A section of the market that switches in place, with its own address. */
function tabItem(
	tab: MarketTab,
	title: string,
	view: MarketView,
	onTab: (tab: MarketTab) => void
): SubNavItem {
	const qs = marketViewQuery({ ...view, sell: "", tab });
	return {
		active: view.tab === tab,
		href: `/market${qs ? `?${qs}` : ""}`,
		onSelect: () => onTab(tab),
		title,
	};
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
	const items: SubNavItem[] = [
		tabItem("listings", "Listings", view, onTab),
		tabItem("mysteryboxes", "Mystery boxes", view, onTab),
		{
			active: false,
			href: POSTS_HREF,
			title: (
				<>
					Trade posts
					{open > 0 ? (
						<SubNavCount
							value={
								<>
									<Num value={open} />
									<span className="sr-only"> open</span>
								</>
							}
						/>
					) : null}
				</>
			),
		},
		...(showOutpost ? [tabItem("tf2", "The Outpost", view, onTab)] : []),
		tabItem("mine", "My market", view, onTab),
	];
	return <SubNav items={items} label="Market sections" scroll={false} />;
}
