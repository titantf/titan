"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname } from "next/navigation";

import { SectionCount, TodoMark } from "@/components/site/section-count";
import { SubNav, SubNavCount } from "@/components/site/sub-nav";
import { TRADING_PAGES, TRADING_TABS } from "@/config/trading-pages";
import { useFlags } from "@/hooks/use-flags";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { TRADE_COUNTS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import type { OfferCounts } from "./types";

/**
 * The tabs of the trade offers: the one of the page's address is lit. "Live"
 * has its tab on its own page also before the feature flags have loaded.
 */
export function TradingNav() {
	const { liveTrades } = useFlags();
	const showLive = usePathname() === TRADING_PAGES.live.path || liveTrades;
	const t = useT();
	const { data: counts } = useQuery({
		queryFn: () => api.get<OfferCounts>("/api/market/trades/counts"),
		queryKey: TRADE_COUNTS_KEY,
		refetchInterval: livePoll(30_000),
	});
	return (
		<SubNav
			items={TRADING_TABS.filter((view) => view !== "live" || showLive).map(
				(view) => {
					const count =
						view === "received" || view === "sent" ? counts?.[view] : undefined;
					return {
						exact: true,
						href: TRADING_PAGES[view].path,
						title: (
							<>
								{t(TRADING_PAGES[view].label)}
								{count ? <SubNavCount value={count} /> : null}
								{view === "received" ? (
									<TodoMark kinds={["trade-offer"]} />
								) : null}
								{view === "history" ? (
									<SectionCount sections={["answers"]} />
								) : null}
							</>
						),
					};
				}
			)}
			label={t("Trade offers")}
		/>
	);
}
