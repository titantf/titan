"use client";

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { avatarAt, smallAvatar } from "@/lib/avatar";
import { ADMIN_ORDERS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { formatViewerDate, formatViewerDateTime } from "@/lib/utc";
import {
	ActionButtons,
	amountLabel,
	useOrderAction,
} from "./admin-order-actions";
import { SAMPLE_ORDER_QUEUE, SAMPLE_USER_ORDERS } from "./commerce-sample";
import { OrderStatusBadge } from "./item-visuals";
import {
	NoMatch,
	OrderFilterBar,
	QUEUE_CHOICES,
	useOrderFilters,
	userChoices,
} from "./order-filter-bar";
import { filterOrders } from "./order-filters";
import type { ExchangeOrder, QueueRow } from "./types";

export type { QueueRow } from "./types";

/** orders.php / external/admin/orders.php: pending + failed queue, updated live (polls every 20 s without the live stream). */
export function AdminOrdersQueue() {
	const queryClient = useQueryClient();
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<{ items: QueueRow[] }>("/api/commerce/admin/orders"),
		queryKey: ADMIN_ORDERS_KEY,
		refetchInterval: livePoll(20_000),
	});
	const action = useOrderAction(() =>
		queryClient.invalidateQueries({ queryKey: ADMIN_ORDERS_KEY })
	);
	const { filter, setFilters } = useOrderFilters(false);
	return (
		<QueryView
			data={data}
			empty={
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>Queue is empty</EmptyTitle>
						<EmptyDescription>
							No pending or failed delivery orders.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			}
			error={error}
			errorTitle="Couldn't load the order queue"
			isEmpty={(queue) => queue.items.length === 0}
			label="Loading the order queue"
			loading={isPending}
			onRetry={() => refetch()}
			sample={SAMPLE_ORDER_QUEUE}
		>
			{(queue) => {
				const rows = filterOrders(queue.items, filter);
				return (
					<div className="space-y-3">
						<OrderFilterBar
							choices={QUEUE_CHOICES}
							filter={filter}
							onChange={setFilters}
							search
							shown={rows.length}
							total={queue.items.length}
						/>
						<div className="rounded-lg bg-tint">
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Actions</TableHead>
										<TableHead>Date</TableHead>
										<TableHead>User</TableHead>
										<TableHead>Type</TableHead>
										<TableHead>Amount</TableHead>
										<TableHead>Status</TableHead>
										<TableHead>Trade offer</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{rows.length === 0 ? <NoMatch colSpan={7} /> : null}
									{rows.map((r) => (
										<TableRow key={`${r.user.id}-${r.type}`}>
											<TableCell>
												<div className="flex gap-1">
													<ActionButtons
														onAction={(a, checkedOnSteam) =>
															action.mutate({
																action: a,
																checkedOnSteam,
																target: { type: r.type, userId: r.user.id },
															})
														}
														pending={action.isPending}
														status={r.status}
														target={{ type: r.type, userId: r.user.id }}
														type={r.type}
													/>
													<Button
														aria-label="View user orders"
														nativeButton={false}
														render={
															<Link
																href={
																	`/admin/commerce/orders/${r.user.id}` as Route
																}
															/>
														}
														size="icon-sm"
														variant="ghost"
													>
														<ShieldIcon />
													</Button>
												</div>
											</TableCell>
											<TableCell>{formatViewerDate(r.date)}</TableCell>
											<TableCell>
												<a
													className="flex items-center gap-2 hover:underline"
													href={`https://steamcommunity.com/profiles/${r.user.steamId}`}
													rel="noopener noreferrer"
													target="_blank"
												>
													<Avatar className="size-6">
														<AvatarImage
															alt=""
															src={smallAvatar(r.user.avatar)}
														/>
														<ClassAvatarFallback seed={r.user.name} />
													</Avatar>
													<span className="max-w-40 truncate">
														{r.user.name}
													</span>
												</a>
											</TableCell>
											<TableCell>{r.type}</TableCell>
											<TableCell className="font-mono text-xs">
												{amountLabel(r.type, r.amount)}
												{r.count > 1 ? ` · ${r.count} orders` : ""}
											</TableCell>
											<TableCell>
												<OrderStatusBadge status={r.status} />
											</TableCell>
											<TableCell>
												{r.user.tradeUrl ? (
													<a
														className="text-xs underline"
														href={r.user.tradeUrl}
														rel="noopener noreferrer"
														target="_blank"
													>
														Open
													</a>
												) : (
													<span className="text-muted-foreground text-xs">
														Missing
													</span>
												)}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						</div>
					</div>
				);
			}}
		</QueryView>
	);
}

/** Per-user view: every exchange order of the user + their gems balance. */
export function AdminUserOrders({ userId }: { userId: string }) {
	const queryClient = useQueryClient();
	const key = [...ADMIN_ORDERS_KEY, userId];
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () =>
			api.get<{ orders: ExchangeOrder[]; user: QueueRow["user"] }>(
				`/api/commerce/admin/orders/users/${userId}`
			),
		queryKey: key,
	});
	const action = useOrderAction(() =>
		queryClient.invalidateQueries({ queryKey: key })
	);
	const { filter, setFilters } = useOrderFilters(true);
	return (
		<QueryView
			data={data}
			error={error}
			errorTitle="Couldn't load this user's orders"
			label="Loading this user's orders"
			loading={isPending}
			onRetry={() => refetch()}
			sample={SAMPLE_USER_ORDERS}
		>
			{(shown) => {
				const rows = filterOrders(shown.orders, filter);
				return (
					<div className="space-y-4">
						<div className="flex flex-wrap items-center gap-3 rounded-lg bg-tint p-3">
							<Avatar className="size-10">
								<AvatarImage alt="" src={avatarAt(shown.user.avatar, 40)} />
								<ClassAvatarFallback seed={shown.user.name} />
							</Avatar>
							<div className="flex-1">
								<p className="font-medium">{shown.user.name}</p>
								<p className="font-mono text-muted-foreground text-xs">
									{shown.user.steamId}
								</p>
							</div>
							<p className="text-sm">
								<CurrencyAmount amount={shown.user.gems} currency="gems" />
							</p>
							{shown.user.tradeUrl ? (
								<Button
									nativeButton={false}
									render={
										<a
											href={shown.user.tradeUrl}
											rel="noopener noreferrer"
											target="_blank"
										/>
									}
									size="sm"
									variant="outline"
								>
									Trade offer URL
								</Button>
							) : null}
						</div>
						{shown.orders.length > 1 ? (
							<OrderFilterBar
								choices={userChoices(shown.orders)}
								filter={filter}
								onChange={setFilters}
								shown={rows.length}
								total={shown.orders.length}
							/>
						) : null}
						<div className="rounded-lg bg-tint">
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Date</TableHead>
										<TableHead>Type</TableHead>
										<TableHead>Amount</TableHead>
										<TableHead>Status</TableHead>
										<TableHead className="text-right">Actions</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{rows.length === 0 && shown.orders.length > 0 ? (
										<NoMatch colSpan={5} />
									) : null}
									{rows.map((o) => (
										<TableRow key={o.id}>
											<TableCell>{formatViewerDateTime(o.date)}</TableCell>
											<TableCell>{o.type}</TableCell>
											<TableCell className="font-mono text-xs">
												{amountLabel(o.type, o.amount)}
											</TableCell>
											<TableCell>
												<OrderStatusBadge status={o.status} />
											</TableCell>
											<TableCell className="text-right">
												{["pending", "failed"].includes(o.status) &&
												["Withdraw Gems", "Buy Keys", "Buy Refined"].includes(
													o.type
												) ? (
													<div className="flex justify-end">
														<ActionButtons
															onAction={(a, checkedOnSteam) =>
																action.mutate({
																	action: a,
																	checkedOnSteam,
																	target: { orderId: o.id },
																})
															}
															pending={action.isPending}
															status={o.status}
															target={{ orderId: o.id }}
															type={o.type}
														/>
													</div>
												) : null}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						</div>
					</div>
				);
			}}
		</QueryView>
	);
}
