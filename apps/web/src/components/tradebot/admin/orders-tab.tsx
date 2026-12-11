"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import { TableCell, TableRow } from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { ADMIN_KEY_PAYMENTS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import type { AdminKeyOrder, Paged } from "../types";
import { OrderActions, OrderStatus, PlayerCell } from "./admin-cells";
import type { OrderFilter } from "./admin-rules";
import { ordersQuery } from "./admin-rules";
import type { AdminColumn } from "./admin-table";
import { AdminTable } from "./admin-table";
import { CloseOrderDialog, FulfilOrderDialog } from "./order-dialogs";
import { OrderFilters } from "./order-filters";
import { useOrderActions } from "./use-admin-actions";

const COLUMNS: AdminColumn[] = [
	{ label: "Created" },
	{ label: "Player" },
	{ label: "Code" },
	{ label: "Months", numeric: true },
	{ label: "Keys", numeric: true },
	{ label: "Status" },
	{ label: "Trade offer" },
	{ label: "" },
];

/** Key payment orders: filter, search, manual fulfil and close. */
export function OrdersTab() {
	const [filter, setFilter] = useState<OrderFilter>("");
	const [search, setSearch] = useState("");
	const [page, setPage] = useState(1);
	const actions = useOrderActions();

	const orders = useQuery({
		queryFn: () =>
			api.get<Paged<AdminKeyOrder>>(
				"/api/tradebot/admin/orders",
				ordersQuery(filter, search, page)
			),
		queryKey: [...ADMIN_KEY_PAYMENTS_KEY, filter, search, page],
		refetchInterval: livePoll(20_000),
	});

	return (
		<div className="space-y-3">
			<OrderFilters
				filter={filter}
				onFilter={(next) => {
					setFilter(next);
					setPage(1);
				}}
				onSearch={(next) => {
					setSearch(next);
					setPage(1);
				}}
			/>
			{orders.isPending ? (
				<Skeleton className="h-64 w-full" />
			) : (
				<AdminTable
					columns={COLUMNS}
					empty="No orders."
					onPage={setPage}
					page={orders.data?.page ?? 1}
					pages={orders.data?.pages ?? 1}
					rows={(orders.data?.items ?? []).map((o) => (
						<TableRow key={o.id}>
							<TableCell className="text-muted-foreground">
								<RelativeTime date={o.createdAt} />
							</TableCell>
							<TableCell>
								<PlayerCell row={o} />
							</TableCell>
							<TableCell className="font-mono">{o.code}</TableCell>
							<TableCell className="text-right">{o.months}</TableCell>
							<TableCell className="text-right">{o.keysRequired}</TableCell>
							<TableCell>
								<OrderStatus order={o} />
							</TableCell>
							<TableCell className="font-mono text-xs">
								{o.tradeOfferId ?? "—"}
							</TableCell>
							<TableCell className="space-x-1 text-right">
								<OrderActions
									onClose={() => actions.setFailFor(o)}
									onFulfil={() => actions.setFulfilFor(o)}
									order={o}
								/>
							</TableCell>
						</TableRow>
					))}
				/>
			)}
			<FulfilOrderDialog actions={actions} />
			<CloseOrderDialog actions={actions} />
		</div>
	);
}
