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

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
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

	const failed = error ?? metaQuery.error;
	if (failed && !(data && meta)) {
		return (
			<PageContainer>
				<PageHeader title="Gems Exchange" />
				<QueryError
					error={failed}
					onRetry={() => {
						refetch();
						metaQuery.refetch();
					}}
					title="Couldn't load the exchange"
				/>
			</PageContainer>
		);
	}
	if (isPending || !data || !meta) {
		return (
			<PageContainer>
				<PageHeader title="Gems Exchange" />
				<Skeleton className="mb-4 h-44 w-full rounded-xl" />
				<Skeleton className="h-64 w-full rounded-xl" />
			</PageContainer>
		);
	}
	const { gems } = data.wallets;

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
							History
						</Button>
						<Button
							nativeButton={false}
							render={<Link href="/orders" />}
							variant="outline"
						>
							Orders
						</Button>
					</>
				}
				description="Your wallets, what came in and went out, and every way to turn gems into credits or TF2 metal."
				title="Gems Exchange"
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
					<TabsTrigger value="withdraw">Withdraw metal</TabsTrigger>
					<TabsTrigger value="buy">Buy gems</TabsTrigger>
					<TabsTrigger value="tf2">Keys &amp; refined</TabsTrigger>
					<TabsTrigger value="store">Store</TabsTrigger>
					<TabsTrigger value="exppacks">EXP packs</TabsTrigger>
				</TabsList>
				<TabsContent className="pt-4" value="overview">
					<ExchangeDashboard />
				</TabsContent>
				<TabsContent className="pt-4" value="sell">
					<SellCard gems={gems} meta={meta} />
				</TabsContent>
				<TabsContent className="pt-4" value="withdraw">
					<WithdrawCard data={data} meta={meta} />
				</TabsContent>
				<TabsContent className="pt-4" value="buy">
					<BuyGemsCard />
				</TabsContent>
				<TabsContent className="pt-4" value="tf2">
					<Tf2Card data={data} enabled={meta.checkout.exchange} />
				</TabsContent>
				<TabsContent className="pt-4" value="store">
					<StoreCard />
				</TabsContent>
				<TabsContent className="pt-4" value="exppacks">
					<ExpPackGrid />
				</TabsContent>
			</Tabs>
		</PageContainer>
	);
}
