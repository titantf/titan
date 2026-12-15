"use client";

import { searchWords } from "@hype/contracts/search-words";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { PurchasesNav } from "@/components/commerce/purchases-nav";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { exchangeOrdersKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { SAMPLE_ORDER_HISTORY } from "./commerce-sample";
import { OrderList } from "./order-list";
import type { OrderHistory } from "./types";

/**
 * history.php / history_pending.php / gems.php Orders tab. `query` is the
 * page's `?q=` search, run inside the current tab.
 */
export function OrdersView({ query = "" }: { query?: string }) {
	const [view, setView] = useState<"history" | "pending">("history");
	const [page, setPage] = useState(1);
	const words = searchWords(query);
	const searching = words.length > 0;
	const q = searching ? query.trim() : "";
	// A new search starts on the first page.
	const [searched, setSearched] = useState(q);
	if (searched !== q) {
		setSearched(q);
		setPage(1);
	}
	const { data, error, isPending, refetch } = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<OrderHistory>("/api/commerce/exchange/orders", {
				limit: 50,
				page,
				q: q || undefined,
				view,
			}),
		queryKey: [...exchangeOrdersKey(view, page), q],
		refetchInterval: view === "pending" ? livePoll(30_000) : false,
	});
	// Nothing to search in a tab without orders.
	const showSearch = searching || !data || data.total > 0;

	return (
		<PageContainer className="max-w-3xl">
			<PurchasesNav />
			<PageHeader
				actions={
					<Button nativeButton={false} render={<Link href="/gems" />} size="sm">
						Gems
					</Button>
				}
				description="Orders are processed by a human within 16 hours. Open a support ticket if an item is no longer available or a delivered order never arrived."
				title="Gem orders"
			/>
			<Tabs
				className="mb-4"
				onValueChange={(v) => {
					setView(v as "history" | "pending");
					setPage(1);
				}}
				value={view}
			>
				<TabsList>
					<TabsTrigger value="history">History</TabsTrigger>
					<TabsTrigger value="pending">
						Pending
						{data?.pendingCount ? (
							<Badge className="ml-1" variant="secondary">
								{data.pendingCount}
							</Badge>
						) : null}
					</TabsTrigger>
				</TabsList>
			</Tabs>
			{showSearch ? (
				<div className="mb-4 max-w-xl space-y-2">
					<ListSearch
						label="Search your orders"
						placeholder="Search orders by type, status or number"
					/>
					<SearchSummary
						clearHref="/orders"
						count={data?.total ?? 0}
						noun={["order", "orders"]}
						query={searching && data ? query : ""}
					/>
				</div>
			) : null}
			<QueryView
				data={data}
				empty={
					searching ? (
						<NoMatches clearHref="/orders" query={query} what="orders" />
					) : (
						<Empty className="border border-dashed">
							<EmptyHeader>
								<EmptyTitle>
									{view === "pending" ? "Delivered" : "No history"}
								</EmptyTitle>
								<EmptyDescription>
									{view === "pending"
										? "All of your orders were delivered, great!"
										: "You haven't used the exchange before."}
								</EmptyDescription>
							</EmptyHeader>
							<EmptyContent>
								<Button
									nativeButton={false}
									render={<Link href="/gems" />}
									variant="outline"
								>
									Go to the exchange
								</Button>
							</EmptyContent>
						</Empty>
					)
				}
				error={error}
				errorTitle="Couldn't load your orders"
				isEmpty={(shown) => shown.items.length === 0}
				label="Loading your orders"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_ORDER_HISTORY}
			>
				{(shown) => (
					<>
						<OrderList orders={shown.items} words={words} />
						{shown.pages > 1 ? (
							<div className="mt-4 flex items-center justify-center gap-2">
								<Button
									disabled={page <= 1}
									onClick={() => setPage((p) => p - 1)}
									size="sm"
									variant="outline"
								>
									Previous
								</Button>
								<span className="text-muted-foreground text-xs">
									Page {shown.page} of {shown.pages}
								</span>
								<Button
									disabled={page >= shown.pages}
									onClick={() => setPage((p) => p + 1)}
									size="sm"
									variant="outline"
								>
									Next
								</Button>
							</div>
						) : null}
					</>
				)}
			</QueryView>
		</PageContainer>
	);
}
