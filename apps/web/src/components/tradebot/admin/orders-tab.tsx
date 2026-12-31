"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import { TableRow } from "@hype/ui/components/table";
import { useInfiniteQuery } from "@tanstack/react-query";

import { StackCell } from "@/components/admin/kit/stack-table";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { ADMIN_KEY_PAYMENTS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { ProductAmount } from "../panel/product-amount";
import { orderGives } from "../panel/view";
import type { AdminKeyOrder, Paged } from "../types";
import { OrderActions, OrderStatus, PlayerCell } from "./admin-cells";
import { ordersQuery } from "./admin-rules";
import { type AdminColumn, AdminTable } from "./admin-table";
import { NewOrdersState } from "./new-orders-state";
import { CloseOrderDialog, FulfilOrderDialog } from "./order-dialogs";
import { OrderFilters, useOrdersView } from "./order-filters";
import { useOrderActions } from "./use-admin-actions";

const COLUMNS: AdminColumn[] = [
	{ label: "Created" },
	{ label: "Player" },
	{ label: "Code" },
	{ label: "Gives" },
	{ label: "Gets" },
	{ label: "Status" },
	{ label: "Trade offer" },
	{ label: "" },
];

/** Trade bot orders: search, filter, order, manual fulfil and close. */
export function OrdersTab() {
	const { set, view } = useOrdersView();
	const actions = useOrderActions();
	const query = ordersQuery(view, 1);

	const orders = useInfiniteQuery({
		getNextPageParam: (last: Paged<AdminKeyOrder>) => nextPageParam(last),
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<Paged<AdminKeyOrder>>("/api/tradebot/admin/orders", {
				...query,
				page: pageParam,
			}),
		queryKey: [...ADMIN_KEY_PAYMENTS_KEY, query],
		refetchInterval: livePoll(20_000),
	});
	const items = uniqueItems(orders.data?.pages, (o) => o.id);
	const filtered = Boolean(query.q || query.status || query.stuck);

	return (
		<div className="space-y-3">
			<NewOrdersState />
			<OrderFilters onChange={set} view={view} />
			{orders.isPending ? <Skeleton className="h-64 w-full" /> : null}
			{orders.isError && !orders.data ? (
				<QueryError error={orders.error} onRetry={() => orders.refetch()} />
			) : null}
			{orders.data ? (
				<AdminTable
					columns={COLUMNS}
					empty={
						filtered
							? "No order matches. Try another code, player or status."
							: "No orders."
					}
					end={
						<InfiniteEnd
							count={items.length}
							noun="orders"
							query={orders}
							skeletonClassName="h-12 rounded-md"
						/>
					}
					rows={items.map((o) => (
						<TableRow key={o.id}>
							<StackCell className="text-muted-foreground" label="Created">
								<RelativeTime date={o.createdAt} />
							</StackCell>
							<StackCell lead>
								<PlayerCell row={o} />
							</StackCell>
							<StackCell className="font-mono" label="Code">
								{o.code}
							</StackCell>
							<StackCell className="tabular-nums" label="Gives">
								{orderGives(o)}
							</StackCell>
							<StackCell className="tabular-nums" label="Gets">
								<ProductAmount
									months={o.months}
									payout={o.payout}
									product={o.product}
								/>
							</StackCell>
							<StackCell label="Status">
								<OrderStatus order={o} />
							</StackCell>
							<StackCell className="font-mono text-xs" label="Trade offer">
								{o.tradeOfferId ?? "—"}
							</StackCell>
							<StackCell className="space-x-1 text-right">
								<OrderActions
									onClose={() => actions.openFail(o)}
									onFulfil={() => actions.openFulfil(o)}
									order={o}
								/>
							</StackCell>
						</TableRow>
					))}
				/>
			) : null}
			<FulfilOrderDialog actions={actions} />
			<CloseOrderDialog actions={actions} />
		</div>
	);
}
