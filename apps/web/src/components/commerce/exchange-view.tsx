"use client";

import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { useIsMinor } from "@/components/age/use-minor";
import { SteamTradeUrlForm } from "@/components/core/steam-trade-url-form";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { TradeTab } from "@/components/tradebot/panel/trade-tab";
import { useBotConfig } from "@/components/tradebot/panel/use-bot-config";
import { wantOf } from "@/components/tradebot/panel/view";
import { api } from "@/lib/api-client";

import { SellCard, Tf2Card, WithdrawCard } from "./exchange/convert-cards";
import { ExchangeDashboard } from "./exchange/dashboard";
import { ExpPackGrid } from "./exp-pack-grid";
import { useCommerceMeta } from "./hooks";
import type { ExchangeOverview } from "./types";

/** Puts the tab in the address bar in place (no server round trip). */
function showTab(tab: string) {
	const url = new URL(window.location.href);
	url.searchParams.delete("want");
	url.searchParams.set("tab", tab);
	window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

/**
 * The Bank (/bank, was the Gems exchange): the dashboard (wallets, profit, send and gifts,
 * latest activity) and the tabs that convert gems, metal and keys. The parts
 * live in ./exchange/* and components/tradebot/panel. The tab is in the URL
 * (`?tab=`), so a reload and links from other pages keep it; `?want=` picks
 * what "Pay by trade" starts on.
 */
export function ExchangeView() {
	const params = useSearchParams();
	const bot = useBotConfig().data;
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<ExchangeOverview>("/api/commerce/exchange"),
		queryKey: ["commerce", "exchange"],
	});
	const metaQuery = useCommerceMeta();
	const meta = metaQuery.data;
	// Card payments are 18+: hidden for a player who said they are under 18.
	const minor = useIsMinor();

	const failed = error ?? metaQuery.error;
	if (failed && !(data && meta)) {
		return (
			<PageContainer>
				<PageHeader title="Bank" />
				<QueryError
					error={failed}
					onRetry={() => {
						refetch();
						metaQuery.refetch();
					}}
					title="Couldn't load your Bank"
				/>
			</PageContainer>
		);
	}
	if (isPending || !data || !meta) {
		return (
			<PageContainer>
				<PageHeader title="Bank" />
				<Skeleton className="mb-4 h-44 w-full rounded-xl" />
				<Skeleton className="h-64 w-full rounded-xl" />
			</PageContainer>
		);
	}
	const { gems } = data.wallets;
	// Trades need the bot, or the site's Steam trade link (SITE_TRADE_URL) for
	// orders staff check; without both the tab is not offered.
	const trades = Boolean(meta.tradeUrl || (bot && bot.mode !== "manual"));
	const tabs = {
		exppacks: true,
		overview: true,
		sell: true,
		tf2: !minor,
		trade: trades,
		withdraw: true,
	};
	const asked = params.get("tab") ?? "";
	const tab = Object.entries(tabs).some(([key, on]) => on && key === asked)
		? asked
		: "overview";

	return (
		<PageContainer>
			<PageHeader
				actions={
					<>
						<Button
							nativeButton={false}
							render={<Link href="/bank/history" />}
							variant="outline"
						>
							Ledger
						</Button>
						<Button
							nativeButton={false}
							render={<Link href="/orders" />}
							variant="outline"
						>
							Orders
						</Button>
						<Button
							nativeButton={false}
							render={<Link href="/bank/tickets" />}
							variant="outline"
						>
							Reward tickets
						</Button>
					</>
				}
				description="Your credits, gems and lucky coins in one place: convert gems, buy more, send to a friend and see where it all came from."
				title="Bank"
			/>
			{data.hasTradeUrl ? null : (
				<Alert className="mb-4">
					<AlertTitle>Set your Steam trade offer URL</AlertTitle>
					<AlertDescription>
						Save it here and you can withdraw at once. You can also change it in
						your <Link href="/settings/privacy">privacy settings</Link>.
					</AlertDescription>
					<SteamTradeUrlForm saved="" />
				</Alert>
			)}
			<Tabs onValueChange={(next) => showTab(String(next))} value={tab}>
				<TabsList className="flex-wrap">
					<TabsTrigger value="overview">Overview</TabsTrigger>
					{trades ? (
						<TabsTrigger value="trade">Pay by trade</TabsTrigger>
					) : null}
					<TabsTrigger value="sell">Convert gems</TabsTrigger>
					<TabsTrigger value="withdraw">Withdraw metal</TabsTrigger>
					{minor ? null : (
						<TabsTrigger value="tf2">Buy keys &amp; refined</TabsTrigger>
					)}
					<TabsTrigger value="exppacks">EXP packs</TabsTrigger>
				</TabsList>
				<TabsContent className="pt-4" value="overview">
					<ExchangeDashboard />
				</TabsContent>
				{trades ? (
					<TabsContent className="pt-4" value="trade">
						<TradeTab want={wantOf(params.get("want"))} />
					</TabsContent>
				) : null}
				<TabsContent className="pt-4" value="sell">
					<SellCard gems={gems} meta={meta} />
				</TabsContent>
				<TabsContent className="pt-4" value="withdraw">
					<WithdrawCard data={data} meta={meta} />
				</TabsContent>
				{minor ? null : (
					<TabsContent className="pt-4" value="tf2">
						<Tf2Card data={data} enabled={meta.checkout.exchange} />
					</TabsContent>
				)}
				<TabsContent className="pt-4" value="exppacks">
					<ExpPackGrid />
				</TabsContent>
			</Tabs>
		</PageContainer>
	);
}
