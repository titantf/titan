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
import {
	keepPreviousData,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { TodoMark } from "@/components/site/section-count";
import {
	isOpen,
	orderGets,
	orderGives,
} from "@/components/tradebot/panel/view";
import type { KeyOrder } from "@/components/tradebot/types";
import { api } from "@/lib/api-client";
import { EXCHANGE_ORDERS_KEY, KEY_ORDER_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { listHref } from "@/lib/search-query";

import { SAMPLE_ORDER_HISTORY } from "./commerce-sample";
import { emptyWords } from "./order-empty";
import { OrderList } from "./order-list";
import type { OrderHistory } from "./types";

/** The player's Steam trade order while it is open; null otherwise. */
function useOpenTrade(): KeyOrder | null {
	const { data } = useQuery({
		queryFn: () =>
			api.get<{ order: KeyOrder | null }>("/api/tradebot/orders/current"),
		queryKey: KEY_ORDER_KEY,
		refetchInterval: livePoll(30_000),
	});
	const order = data?.order;
	return order && isOpen(order) ? order : null;
}

/** An open Steam trade: it goes on, and is cancelled, on the exchange. */
function OpenTrade({ order }: { order: KeyOrder }) {
	return (
		<div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-card p-4">
			<div className="min-w-0 flex-1">
				<p className="font-semibold">
					{orderGives(order)} for {orderGets(order)}
				</p>
				<p className="text-muted-foreground text-sm">
					Steam trade {order.code}
				</p>
			</div>
			<Button
				nativeButton={false}
				render={<Link href="/bank/exchange" />}
				variant="outline"
			>
				Open the trade
			</Button>
		</div>
	);
}

type View = "history" | "pending";

/** A tab's address; History is the plain page. */
const viewHref = (view: View, q = ""): Route =>
	listHref("/orders", { q, view: view === "pending" ? view : null });

/**
 * history.php / history_pending.php / gems.php Orders tab. `query` is the
 * page's `?q=` search, run inside the current tab. The tab is in the address
 * too, so Back and a refresh keep it.
 */
export function OrdersView({ query = "" }: { query?: string }) {
	const view: View =
		useSearchParams().get("view") === "pending" ? "pending" : "history";
	const trade = useOpenTrade();
	const words = searchWords(query);
	const searching = words.length > 0;
	const q = searching ? query.trim() : "";
	const list = useInfiniteQuery({
		getNextPageParam: (lastPage: OrderHistory) => nextPageParam(lastPage),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<OrderHistory>("/api/commerce/exchange/orders", {
				limit: 50,
				page: Number(pageParam),
				q: q || undefined,
				view,
			}),
		// Under EXCHANGE_ORDERS_KEY so an economy refresh still reaches it.
		queryKey: [...EXCHANGE_ORDERS_KEY, view, q],
		refetchInterval: view === "pending" ? livePoll(30_000) : false,
	});
	const { error, isPending, refetch } = list;
	// Every page's orders in one list; the totals come from the latest page.
	const last = list.data?.pages.at(-1);
	const pending = (last?.pendingCount ?? 0) + (trade ? 1 : 0);
	const none = emptyWords(view, { pending, trading: trade !== null });
	const data = last
		? { ...last, items: uniqueItems(list.data?.pages, (o) => o.id) }
		: undefined;
	// Nothing to search in a tab without orders.
	const showSearch = searching || !data || data.total > 0;

	return (
		<PageContainer>
			<PageHeader
				actions={
					<>
						<Button
							nativeButton={false}
							render={<Link href="/billing" />}
							variant="outline"
						>
							Billing
						</Button>
						<Button
							nativeButton={false}
							render={<Link href="/supply/orders" />}
							variant="outline"
						>
							Supply orders
						</Button>
					</>
				}
				description="Orders are processed by a human within 16 hours. Open a support ticket if an item is no longer available or a delivered order never arrived."
				title="Orders"
			/>
			<Tabs
				className="mb-4"
				onValueChange={(v) =>
					window.history.pushState(null, "", viewHref(v as View, query))
				}
				value={view}
			>
				<TabsList>
					<TabsTrigger value="history">History</TabsTrigger>
					<TabsTrigger value="pending">
						Pending
						{pending ? (
							<Badge className="ml-1" variant="secondary">
								{pending}
							</Badge>
						) : null}
						<TodoMark className="ml-1" kinds={["item-offer"]} />
					</TabsTrigger>
				</TabsList>
			</Tabs>
			{trade && view === "pending" ? <OpenTrade order={trade} /> : null}
			{showSearch ? (
				<div className="mb-4 max-w-xl space-y-2">
					<ListSearch
						label="Search your orders"
						placeholder="Search type, status or number"
					/>
					<SearchSummary
						clearHref={viewHref(view)}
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
						<NoMatches clearHref={viewHref(view)} query={query} what="orders" />
					) : (
						<Empty className="border border-dashed">
							<EmptyHeader>
								<EmptyTitle>{none.title}</EmptyTitle>
								<EmptyDescription>{none.text}</EmptyDescription>
							</EmptyHeader>
							<EmptyContent>
								<Button
									nativeButton={false}
									render={<Link href="/bank" />}
									variant="outline"
								>
									Go to the Bank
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
						<InfiniteEnd
							count={shown.items.length}
							noun="orders"
							query={list}
							skeletonClassName="h-24 rounded-xl"
						/>
					</>
				)}
			</QueryView>
		</PageContainer>
	);
}
