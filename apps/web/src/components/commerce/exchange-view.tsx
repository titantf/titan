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

import { useIsMinor } from "@/components/age/use-minor";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { useFlags } from "@/hooks/use-flags";
import { api } from "@/lib/api-client";

import { SellCard, Tf2Card, WithdrawCard } from "./exchange/convert-cards";
import { ExchangeDashboard } from "./exchange/dashboard";
import { BuyGemsCard, StoreCard } from "./exchange/metal-cards";
import { ExpPackGrid } from "./exp-pack-grid";
import { useCommerceMeta } from "./hooks";
import type { ExchangeOverview } from "./types";

/**
 * The exchange (/gems): the dashboard (wallets, profit, send and gifts,
 * latest activity) and the tabs that convert gems, metal and keys. The parts
 * live in ./exchange/*.
 */
export function ExchangeView() {
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<ExchangeOverview>("/api/commerce/exchange"),
		queryKey: ["commerce", "exchange"],
	});
	const metaQuery = useCommerceMeta();
	const meta = metaQuery.data;
	// Staff switch metal withdrawals off at /admin/flags: the tab goes away
	// (the API refuses new ones too); placed orders stay in /orders.
	const { exchangeWithdrawals } = useFlags();
	// Card payments are 18+: hidden for a player who said they are under 18.
	const minor = useIsMinor();

	const failed = error ?? metaQuery.error;
	if (failed && !(data && meta)) {
		return (
			<PageContainer>
				<PageHeader title="Gems" />
				<QueryError
					error={failed}
					onRetry={() => {
						refetch();
						metaQuery.refetch();
					}}
					title="Couldn't load your gems"
				/>
			</PageContainer>
		);
	}
	if (isPending || !data || !meta) {
		return (
			<PageContainer>
				<PageHeader title="Gems" />
				<Skeleton className="mb-4 h-44 w-full rounded-xl" />
				<Skeleton className="h-64 w-full rounded-xl" />
			</PageContainer>
		);
	}
	const { gems } = data.wallets;
	// Metal orders need the site's Steam trade link (SITE_TRADE_URL); without it
	// the Buy gems and Store tabs are not offered.
	const metal = Boolean(meta.tradeUrl);

	return (
		<PageContainer>
			<PageHeader
				actions={
					<>
						<Button
							nativeButton={false}
							render={<Link href="/gems/history" />}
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
							render={<Link href="/gems/tickets" />}
							variant="outline"
						>
							Tickets
						</Button>
					</>
				}
				description="Buy gems, and swap them for items and Titan+."
				title="Gems"
			/>
			{data.hasTradeUrl ? null : (
				<Alert className="mb-4">
					<AlertTitle>Set your Steam trade offer URL</AlertTitle>
					<AlertDescription>
						You have not submitted your Steam trade offer URL, which is required
						to receive items from the exchange.{" "}
						<Link className="underline" href="/settings/privacy">
							Update it in settings
						</Link>
						.
					</AlertDescription>
				</Alert>
			)}
			<Tabs defaultValue="overview">
				<TabsList className="flex-wrap">
					<TabsTrigger value="overview">Overview</TabsTrigger>
					<TabsTrigger value="sell">Convert gems</TabsTrigger>
					{exchangeWithdrawals ? (
						<TabsTrigger value="withdraw">Withdraw metal</TabsTrigger>
					) : null}
					{metal ? <TabsTrigger value="buy">Buy gems</TabsTrigger> : null}
					{minor ? null : (
						<TabsTrigger value="tf2">Keys &amp; refined</TabsTrigger>
					)}
					{metal ? <TabsTrigger value="store">Store</TabsTrigger> : null}
					<TabsTrigger value="exppacks">EXP packs</TabsTrigger>
				</TabsList>
				<TabsContent className="pt-4" value="overview">
					<ExchangeDashboard />
				</TabsContent>
				<TabsContent className="pt-4" value="sell">
					<SellCard gems={gems} meta={meta} />
				</TabsContent>
				{exchangeWithdrawals ? (
					<TabsContent className="pt-4" value="withdraw">
						<WithdrawCard data={data} meta={meta} />
					</TabsContent>
				) : null}
				{metal ? (
					<TabsContent className="pt-4" value="buy">
						<BuyGemsCard />
					</TabsContent>
				) : null}
				{minor ? null : (
					<TabsContent className="pt-4" value="tf2">
						<Tf2Card data={data} enabled={meta.checkout.exchange} />
					</TabsContent>
				)}
				{metal ? (
					<TabsContent className="pt-4" value="store">
						<StoreCard />
					</TabsContent>
				) : null}
				<TabsContent className="pt-4" value="exppacks">
					<ExpPackGrid />
				</TabsContent>
			</Tabs>
		</PageContainer>
	);
}
