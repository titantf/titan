import {
	BoxIcon,
	ClipboardListIcon,
	GavelIcon,
	ListIcon,
	PackageOpenIcon,
	TagIcon,
} from "lucide-react";

import type { MarketSection } from "./market-sections";
import type { NavChild } from "./nav-types";

export interface MarketPage extends NavChild {
	/** A tab of `/market` itself: the page switches to it in place. */
	tab?: MarketSection;
}

/**
 * The pages of the Market, in order (#1334): the one list behind the rows
 * under Market in the sidebar (main-tabs.ts) and the tabs on every page in it
 * (market-tabs.tsx). Add, rename or move a page here, never in one of them.
 */
export const MARKET_PAGES: readonly MarketPage[] = [
	{
		href: "/market",
		icon: ListIcon,
		// The Market's own page: "market" is the main item.
		id: "market.listings",
		tab: "listings",
		longTitle: "Market listings",
		title: "Listings",
	},
	{
		auth: true,
		href: "/market/orders",
		icon: ClipboardListIcon,
		longTitle: "Market orders",
		title: "Your orders",
	},
	{
		// What players put up, or Titan's own.
		flag: ["auctions", "houseAuctions"],
		href: "/market/auctions",
		icon: GavelIcon,
		longTitle: "Market auctions",
		title: "Auctions",
	},
	{
		href: "/market/bundles",
		icon: BoxIcon,
		id: "market.mysteryboxes",
		tab: "mysteryboxes",
		title: "Bundles",
	},
	{
		href: "/drops",
		icon: PackageOpenIcon,
		title: "Drops",
	},
	{
		auth: true,
		href: "/market/mine",
		icon: TagIcon,
		id: "market.mine",
		tab: "mine",
		title: "My market",
	},
];

/** The ones below Listings, which is the Market's own page. */
export const MARKET_CHILDREN: NavChild[] = MARKET_PAGES.filter(
	(page) => page.href !== "/market"
).map(({ tab: _tab, ...page }) => page);
