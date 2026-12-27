"use client";

import type { PageResult } from "@hype/contracts/pagination";
import type {
	SupplyAdminActionResult,
	SupplyAdminOrder,
	SupplyOrderAction,
	SupplyOrderStatus,
	SupplyPlayer,
} from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import {
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { staffPlayerHref } from "@/components/admin/kit/person";
import { StackCell, StackTable } from "@/components/admin/kit/stack-table";
import { toastError } from "@/components/commerce/use-api-error";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { ReasonDialog } from "@/components/core/reason-dialog";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { QueryError } from "@/components/site/query-state";
import { PlayerLink } from "@/components/social/profile-hover";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { chargeLabel, linesLabel, ORDER_STATUS_LABEL } from "../format";
import { supplyOrdersQuery } from "./supply-filters";
import { SupplyOrderFilters, useSupplyOrdersView } from "./supply-list-filters";

const STATUS_TONE: Record<SupplyOrderStatus, string> = {
	cancelled: "bg-tint text-muted-foreground",
	delivered: "bg-success/15 text-success",
	failed: "bg-warning/15 text-warning",
	queued: "bg-brand/15 text-brand-text",
	refunded: "bg-tint text-muted-foreground",
};

const ACTIONS: Record<
	SupplyOrderAction,
	{
		confirm: string;
		description: (order: SupplyAdminOrder) => ReactNode;
		from: SupplyOrderStatus[];
		label: string;
	}
> = {
	deliver: {
		confirm: "Deliver now",
		description: (o) =>
			`${linesLabel(o.items)} go into the inventory of ${o.recipient?.name ?? o.buyer.name} now, and they are notified.`,
		from: ["queued", "failed"],
		label: "Deliver now",
	},
	fail: {
		confirm: "Stop delivery",
		description: (o) => (
			<>
				The delivery job leaves this order alone.{" "}
				<CurrencyAmount amount={o.price} currency={o.currency} /> stays held
				until you deliver or refund it. {o.buyer.name} is notified.
			</>
		),
		from: ["queued"],
		label: "Fail",
	},
	refund: {
		confirm: "Refund",
		description: (o) => (
			<>
				<CurrencyAmount amount={o.price} currency={o.currency} /> goes back to{" "}
				{o.buyer.name}, the stock unit returns to the offer and nothing is
				delivered.
			</>
		),
		from: ["queued", "failed"],
		label: "Refund",
	},
};

function emptyText(searching: boolean, oneOffer: boolean): string {
	if (searching) {
		return "No order of a player matching this search.";
	}
	return oneOffer
		? "Nobody ordered this offer in this state."
		: "No order in this state.";
}

function Player({ player }: { player: SupplyPlayer }) {
	const href = staffPlayerHref(player.id);
	const name = player.name || player.steamId || "Unknown player";
	return player.steamId ? (
		<PlayerLink
			className="hover:underline"
			href={href}
			steamId={player.steamId}
		>
			{name}
		</PlayerLink>
	) : (
		<Link className="hover:underline" href={href}>
			{name}
		</Link>
	);
}

/** The offer the queue is narrowed to (its buyers). */
export interface OrdersOfferFilter {
	id: string;
	title: string;
}

/**
 * Staff queue of supply orders: search by player, deliver now, fail, refund.
 * The filters live in the address bar, also the one offer whose buyers it
 * shows. `opened` is the offer "Buyers" was pressed on: it gives the title
 * until an order of it does.
 */
export function OrdersQueue({ opened }: { opened: OrdersOfferFilter | null }) {
	const queryClient = useQueryClient();
	const { set, view } = useSupplyOrdersView();
	const { offerId } = view;
	const query = supplyOrdersQuery(view, 1);
	const orders = useInfiniteQuery({
		getNextPageParam: (last: PageResult<SupplyAdminOrder>) =>
			nextPageParam(last),
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<PageResult<SupplyAdminOrder>>(
				"/api/commerce/admin/supply/orders",
				{ ...query, page: pageParam }
			),
		queryKey: ["commerce", "supply", "admin", "orders", query],
		refetchInterval: livePoll(30_000),
	});
	const act = useMutation({
		mutationFn: ({
			action,
			order,
			reason,
		}: {
			action: SupplyOrderAction;
			order: SupplyAdminOrder;
			reason: string;
		}) =>
			api.post<SupplyAdminActionResult>(
				`/api/commerce/admin/supply/orders/${order.id}/${action}`,
				{ reason }
			),
		onError: (error) => {
			toastError(error);
			queryClient.invalidateQueries({ queryKey: ["commerce", "supply"] });
		},
		onSuccess: (res) => {
			toast.success(
				res.refunded > 0
					? `${res.order.title}: ${chargeLabel(res.order.currency, res.refunded)} refunded to ${res.order.buyer.name}`
					: `${res.order.title}: ${ORDER_STATUS_LABEL[res.order.status].toLowerCase()}`
			);
			queryClient.invalidateQueries({ queryKey: ["commerce", "supply"] });
		},
	});
	const { data } = orders;
	const rows = uniqueItems(data?.pages, (row) => row.id);
	const offerTitle =
		(opened?.id === offerId ? opened?.title : rows[0]?.title) ?? "one offer";
	return (
		<div className="space-y-4">
			<SupplyOrderFilters onChange={set} view={view} />
			{offerId ? (
				<div className="flex flex-wrap items-center gap-2 text-sm">
					<span className="text-muted-foreground">Showing the buyers of</span>
					<span className="inline-flex max-w-full items-center gap-1 rounded-full bg-brand/15 py-0.5 pr-0.5 pl-3 font-medium text-brand-text">
						<span className="truncate">{offerTitle}</span>
						<Button
							aria-label={`Show the orders of every offer, not only ${offerTitle}`}
							className="rounded-full"
							onClick={() => set({ offer: "" })}
							size="icon-xs"
							variant="ghost"
						>
							<XIcon />
						</Button>
					</span>
				</div>
			) : null}
			{orders.isPending ? (
				<Skeleton className="h-64 w-full rounded-xl" />
			) : null}
			{orders.error && !data ? (
				<QueryError
					error={orders.error}
					onRetry={() => orders.refetch()}
					title="Couldn't load the orders"
				/>
			) : null}
			{data && rows.length === 0 ? (
				<p className="rounded-xl bg-card p-4 text-muted-foreground text-sm">
					{emptyText(Boolean(query.player), Boolean(offerId))}
				</p>
			) : null}
			{rows.length > 0 ? (
				<div className="rounded-xl bg-card p-2">
					<StackTable aria-label="Supply orders" stack="3xl">
						<TableHeader>
							<TableRow>
								<TableHead>Order</TableHead>
								<TableHead>Buyer</TableHead>
								<TableHead className="text-right">Paid</TableHead>
								<TableHead>Status</TableHead>
								<TableHead>Ordered / arrives</TableHead>
								<TableHead>Actions</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{rows.map((order) => (
								<TableRow key={order.id}>
									<StackCell className="max-w-64 whitespace-normal" lead>
										<p className="font-medium">{order.title}</p>
										<p className="text-muted-foreground text-xs">
											{linesLabel(order.items)}
										</p>
										{order.reason ? (
											<p className="text-muted-foreground text-xs">
												Staff reason: {order.reason}
											</p>
										) : null}
									</StackCell>
									<StackCell className="whitespace-normal" label="Buyer">
										<Player player={order.buyer} />
										{order.recipient ? (
											<p className="text-muted-foreground text-xs">
												Gift for <Player player={order.recipient} />
											</p>
										) : null}
									</StackCell>
									<StackCell className="text-right tabular-nums" label="Paid">
										<CurrencyAmount
											amount={order.price}
											currency={order.currency}
										/>
									</StackCell>
									<StackCell label="Status">
										<span
											className={`rounded-full px-2 py-0.5 font-medium text-xs ${STATUS_TONE[order.status]}`}
										>
											{ORDER_STATUS_LABEL[order.status]}
										</span>
									</StackCell>
									<StackCell
										className="whitespace-normal text-xs tabular-nums"
										label="Ordered / arrives"
									>
										<p>{formatDateTime(order.orderedAt)}</p>
										<p className="text-muted-foreground">
											{order.deliveredAt
												? `Arrived ${formatDateTime(order.deliveredAt)}`
												: `Due ${formatDateTime(order.deliverAt)}`}
										</p>
									</StackCell>
									<StackCell>
										<div className="flex flex-wrap gap-1.5">
											{(Object.keys(ACTIONS) as SupplyOrderAction[])
												.filter((a) => ACTIONS[a].from.includes(order.status))
												.map((action) => (
													<ReasonDialog
														confirmLabel={ACTIONS[action].confirm}
														description={ACTIONS[action].description(order)}
														destructive={action !== "deliver"}
														key={action}
														onConfirm={(reason) =>
															act.mutate({ action, order, reason })
														}
														title={`${ACTIONS[action].label}: ${order.title}`}
														trigger={
															<Button
																busy={act.isPending}
																size="sm"
																variant={
																	action === "refund"
																		? "destructive"
																		: "outline"
																}
															/>
														}
													>
														{ACTIONS[action].label}
													</ReasonDialog>
												))}
										</div>
									</StackCell>
								</TableRow>
							))}
						</TableBody>
					</StackTable>
				</div>
			) : null}
			<InfiniteEnd
				count={rows.length}
				noun="orders"
				query={orders}
				skeletonClassName="h-16 rounded-lg"
			/>
		</div>
	);
}
