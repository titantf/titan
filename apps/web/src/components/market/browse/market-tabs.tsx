"use client";

import { usePathname } from "next/navigation";

import { RowCount } from "@/components/site/nav-row";
import { SubNav, type SubNavItem } from "@/components/site/sub-nav";
import { MARKET_PAGES, type MarketPage } from "@/config/market-pages";
import { MARKET_SECTIONS, type MarketSection } from "@/config/market-sections";
import { isActivePath, isNavVisible } from "@/config/nav-rules";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { useNavMarks } from "@/hooks/use-nav-marks";
import { useT } from "@/i18n/provider";
import { viewerOf } from "@/lib/staff-role";

import { type MarketView, marketViewHref } from "./filters";

/** The market page's own state: its tabs switch in place. */
interface InPlace {
	onTab: (tab: MarketSection) => void;
	view: MarketView;
}

function tabItem(page: MarketPage, inPlace?: InPlace): SubNavItem {
	const { tab } = page;
	if (!tab) {
		return { href: page.href, title: page.title };
	}
	if (!inPlace) {
		return { exact: true, href: MARKET_SECTIONS[tab].path, title: page.title };
	}
	const { onTab, view } = inPlace;
	return {
		active: view.tab === tab,
		href: marketViewHref({ ...view, sell: "", tab }),
		onSelect: () => onTab(tab),
		title: page.title,
	};
}

/**
 * The tabs on every page of the Market: the same pages in the same order as
 * under Market in the sidebar (config/market-pages.ts, #1334), less the ones
 * that need an account while signed out. The open page always has its tab,
 * also before the feature flags have loaded. The sections of the Market
 * itself (config/market-sections.ts) switch in place (`inPlace`); each has its own address, so it can be opened in a
 * new tab or shared. The row scrolls sideways on a narrow phone.
 */
export function MarketTabs({ inPlace }: { inPlace?: InPlace }) {
	const t = useT();
	const pathname = usePathname();
	const viewer = viewerOf(useMe().data);
	const flags = useFlags();
	// The tab that leads to what Market is marked for in the sidebar (#1869).
	const marks = useNavMarks();
	const items = MARKET_PAGES.filter(
		(page) =>
			isNavVisible(page, viewer, flags) || isActivePath(pathname, page.href)
	).map((page) => ({
		...tabItem(page, inPlace),
		title: (
			<>
				{t(page.title)}
				<RowCount {...marks([{ href: page.href }])} />
			</>
		),
	}));
	return <SubNav items={items} label={t("Market pages")} />;
}
