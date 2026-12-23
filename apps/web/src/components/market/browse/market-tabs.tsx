"use client";

import { SubNav, type SubNavItem } from "@/components/site/sub-nav";
import { MARKET_PAGES, type MarketPage } from "@/config/market-pages";
import { isNavVisible } from "@/config/nav-rules";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { viewerOf } from "@/lib/staff-role";

import { type MarketTab, type MarketView, marketViewQuery } from "./filters";

/** The market page's own state: its tabs switch in place. */
interface InPlace {
	onTab: (tab: MarketTab) => void;
	view: MarketView;
}

function tabItem(page: MarketPage, inPlace?: InPlace): SubNavItem {
	const { tab } = page;
	if (!(inPlace && tab)) {
		return { exact: true, href: page.href, title: page.title };
	}
	const { onTab, view } = inPlace;
	const qs = marketViewQuery({ ...view, sell: "", tab });
	return {
		active: view.tab === tab,
		href: `/market${qs ? `?${qs}` : ""}`,
		onSelect: () => onTab(tab),
		title: page.title,
	};
}

/**
 * The tabs on every page of the Market: the same pages in the same order as
 * under Market in the sidebar (config/market-pages.ts, #1334), less the ones
 * that need an account while signed out. The sections of `/market` switch in
 * place there (`inPlace`); each has its own address, so it can be opened in a
 * new tab or shared. The row scrolls sideways on a narrow phone.
 */
export function MarketTabs({ inPlace }: { inPlace?: InPlace }) {
	const viewer = viewerOf(useMe().data);
	const flags = useFlags();
	const items = MARKET_PAGES.filter((page) =>
		isNavVisible(page, viewer, flags)
	).map((page) => tabItem(page, inPlace));
	return <SubNav items={items} label="Market pages" />;
}
