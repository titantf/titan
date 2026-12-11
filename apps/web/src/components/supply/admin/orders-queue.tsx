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
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState } from "react";
import { toastError } from "@/components/commerce/use-api-error";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryError } from "@/components/site/query-state";
import { profileHref } from "@/components/site/user-chip";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { chargeLabel, linesLabel, ORDER_STATUS_LABEL } from "../format";

const STATUSES: { label: string; value: SupplyOrderStatus | "all" }[] = [
	{ label: "All", value: "all" },
	{ label: "Queued", value: "queued" },
	{ label: "Delivered", value: "delivered" },
	{ label: "Failed", value: "failed" },
	{ label: "Refunded", value: "refunded" },
	{ label: "Cancelled", value: "cancelled" },
];

const STATUS_TONE: Record<SupplyOrderStatus, string> = {
	cancelled: "bg-tint-strong text-muted-foreground",
	delivered: "bg-success/15 text-success",
	failed: "bg-warning/15 text-warning",
	queued: "bg-brand/15 text-brand-text",
	refunded: "bg-tint-strong text-muted-foreground",
};

const ACTIONS: Record<
	SupplyOrderAction,
	{
		confirm: string;
		description: (order: SupplyAdminOrder) => string;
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
		description: (o) =>
			`The delivery job leaves this order alone. ${chargeLabel(o.currency, o.price)} stays held until you deliver or refund it. ${o.buyer.name} is notified.`,
		from: ["queued"],
		label: "Fail",
	},
	refund: {
		confirm: "Refund",
		description: (o) =>
			`${chargeLabel(o.currency, o.price)} goes back to ${o.buyer.name}, the stock unit returns to the offer and nothing is delivered.`,
		from: ["queued", "failed"],
		label: "Refund",
	},
};

function Player({ player }: { player: SupplyPlayer }) {
	const href = profileHref(player.steamId);
	const name = player.name || player.steamId || "Unknown player";
	return href ? (
		<Link className="hover:underline" href={href} prefetch={false}>
			{name}
		</Link>
	) : (
		<span>{name}</span>
	);
}

/** Staff queue of supply orders: search by player, deliver now, fail, refund. */
export function OrdersQueue() {
	const queryClient = useQueryClient();
	const searchId = useId();
	const [status, setStatus] = useState<SupplyOrderStatus | "all">("queued");
	const [page, setPage] = useState(1);
	const [search, setSearch] = useState("");
	const player = useDebouncedValue(search.trim(), 300);
	const orders = useQuery({
		queryFn: () =>
			api.get<PageResult<SupplyAdminOrder>>(
				"/api/commerce/admin/supply/orders",
				{
					limit: 20,
					page,
					player: player || undefined,
					status: status === "all" ? undefined : status,
				}
			),
		queryKey: ["commerce", "supply", "admin", "orders", status, player, page],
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
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<fieldset className="flex flex-wrap gap-1.5">
					<legend className="sr-only">Show orders</legend>
					{STATUSES.map((s) => (
						<Button
							aria-pressed={status === s.value}
							key={s.value}
							onClick={() => {
								setStatus(s.value);
								setPage(1);
							}}
							size="sm"
							variant={status === s.value ? "default" : "outline"}
						>
							{s.label}
						</Button>
					))}
				</fieldset>
				<div className="w-full space-y-1 sm:w-72">
					<Label htmlFor={searchId}>Player</Label>
					<Input
						id={searchId}
						onChange={(e) => {
							setSearch(e.target.value);
							setPage(1);
						}}
						placeholder="Name, Steam ID or user id"
						value={search}
					/>
				</div>
			</div>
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
			{data && data.items.length === 0 ? (
				<p className="bg-card text-muted-foreground rounded-xl p-4 text-sm">
					{player
						? "No order of a player matching this search."
						: "No order in this state."}
				</p>
			) : null}
			{data && data.items.length > 0 ? (
				<div className="bg-card rounded-xl p-2">
					<Table aria-label="Supply orders">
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
							{data.items.map((order) => (
								<TableRow key={order.id}>
									<TableCell className="max-w-64 whitespace-normal">
										<p className="font-medium">{order.title}</p>
										<p className="text-muted-foreground text-xs">
											{linesLabel(order.items)}
										</p>
										{order.reason ? (
											<p className="text-muted-foreground text-xs">
												Staff reason: {order.reason}
											</p>
										) : null}
									</TableCell>
									<TableCell className="whitespace-normal">
										<Player player={order.buyer} />
										{order.recipient ? (
											<p className="text-muted-foreground text-xs">
												Gift for <Player player={order.recipient} />
											</p>
										) : null}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{chargeLabel(order.currency, order.price)}
									</TableCell>
									<TableCell>
										<span
											className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[order.status]}`}
										>
											{ORDER_STATUS_LABEL[order.status]}
										</span>
									</TableCell>
									<TableCell className="text-xs whitespace-normal tabular-nums">
										<p>{formatDateTime(order.orderedAt)}</p>
										<p className="text-muted-foreground">
											{order.deliveredAt
												? `Arrived ${formatDateTime(order.deliveredAt)}`
												: `Due ${formatDateTime(order.deliverAt)}`}
										</p>
									</TableCell>
									<TableCell>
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
																disabled={act.isPending}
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
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			) : null}
			{data && data.pages > 1 ? (
				<div className="flex items-center justify-end gap-2 text-sm">
					<Button
						disabled={page <= 1}
						onClick={() => setPage(page - 1)}
						size="sm"
						variant="outline"
					>
						Previous
					</Button>
					<span className="tabular-nums">
						Page {data.page} of {data.pages}
					</span>
					<Button
						disabled={page >= data.pages}
						onClick={() => setPage(page + 1)}
						size="sm"
						variant="outline"
					>
						Next
					</Button>
				</div>
			) : null}
		</div>
	);
}
