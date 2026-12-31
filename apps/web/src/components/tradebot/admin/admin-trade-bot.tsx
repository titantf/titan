"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsScroller,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import dynamic from "next/dynamic";
import { useRef } from "react";

import { TRADE_BOT_PAGES, type TradeBotTab } from "@/config/admin-tab-pages";
import { useLitTabInView } from "@/hooks/use-lit-tab-in-view";
import { usePageTab } from "@/hooks/use-page-tab";

import { DonationsTab } from "./donations-tab";
import { OrdersTab } from "./orders-tab";
import { PaymentsTab } from "./payments-tab";
import { PayoutsTab } from "./payouts-tab";
import { TradeCasesTab } from "./trade-cases-tab";

// With the search over every admin setting: only this tab loads it.
const WithdrawalRulesTab = dynamic(
	() => import("./withdrawal-rules-tab").then((m) => m.WithdrawalRulesTab),
	{ loading: () => <Skeleton className="h-64 w-full" /> }
);

const TABS = Object.keys(TRADE_BOT_PAGES) as TradeBotTab[];

/** /admin/trade-bot and its tabs: orders, received items, problem trades (#1253), gifts, withdrawals and their rules (#1695). */
export function AdminTradeBot() {
	const [tab, select] = usePageTab(TRADE_BOT_PAGES, "orders", "Admin");
	const bar = useRef<HTMLDivElement>(null);
	useLitTabInView(bar, tab);
	return (
		<Tabs onValueChange={(next) => select(next as TradeBotTab)} value={tab}>
			<TabsScroller ref={bar}>
				<TabsList>
					{TABS.map((key) => (
						<TabsTrigger key={key} value={key}>
							{TRADE_BOT_PAGES[key].label}
						</TabsTrigger>
					))}
				</TabsList>
			</TabsScroller>
			<TabsContent className="pt-3" value="orders">
				<OrdersTab />
			</TabsContent>
			<TabsContent className="pt-3" value="payments">
				<PaymentsTab />
			</TabsContent>
			<TabsContent className="pt-3" value="trades">
				<TradeCasesTab />
			</TabsContent>
			<TabsContent className="pt-3" value="donations">
				<DonationsTab />
			</TabsContent>
			<TabsContent className="pt-3" value="payouts">
				<PayoutsTab />
			</TabsContent>
			<TabsContent className="pt-3" value="rules">
				<WithdrawalRulesTab />
			</TabsContent>
		</Tabs>
	);
}
