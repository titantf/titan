"use client";

import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { QueryError } from "@/components/site/query-state";

import { SUPPLY_KEY, useCancelOrder, useSupplyOrders } from "./hooks";
import { OrderRow } from "./order-row";

/**
 * The signed-in player's supply orders, newest first. `preview` shows the
 * first few with a link to the full list (the /supply page); without it the
 * list pages with "Show more" (/supply/orders).
 */
export function MyOrders({
	preview = false,
	empty,
}: {
	preview?: boolean;
	/** Shown when the player has no orders. */
	empty: ReactNode;
}) {
	const queryClient = useQueryClient();
	const orders = useSupplyOrders(preview ? 5 : 20);
	const cancel = useCancelOrder();
	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: [...SUPPLY_KEY] });
	const pages = orders.data?.pages ?? [];
	const rows = pages.flatMap((page) =>
		page.items.map((order) => ({ now: page.now, order }))
	);
	if (orders.isPending) {
		return (
			<div className="space-y-3">
				<Skeleton className="h-32 w-full rounded-xl" />
				<Skeleton className="h-32 w-full rounded-xl" />
			</div>
		);
	}
	if (orders.error && rows.length === 0) {
		return (
			<QueryError
				error={orders.error}
				onRetry={() => orders.refetch()}
				title="Couldn't load your orders"
			/>
		);
	}
	if (rows.length === 0) {
		return empty;
	}
	return (
		<div className="space-y-3">
			<ul className="space-y-3">
				{rows.map(({ now, order }) => (
					<OrderRow
						cancelling={cancel.isPending}
						key={order.id}
						onArrive={refresh}
						onCancel={(o) => cancel.mutate(o)}
						order={order}
						serverNow={now}
					/>
				))}
			</ul>
			{preview && orders.hasNextPage ? (
				<Button
					nativeButton={false}
					render={<Link href={"/supply/orders" as Route} />}
					variant="outline"
				>
					All my orders
				</Button>
			) : null}
			{!preview && orders.hasNextPage ? (
				<Button
					className="w-full"
					disabled={orders.isFetchingNextPage}
					onClick={() => orders.fetchNextPage()}
					variant="outline"
				>
					{orders.isFetchingNextPage ? "Loading" : "Show more"}
				</Button>
			) : null}
		</div>
	);
}
