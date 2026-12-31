"use client";

import { unmetRequirementsText } from "@hype/contracts/withdrawal-limits";
import { Button } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PackageIcon, ShieldIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Person } from "@/components/admin/kit/person";
import { EmptyState } from "@/components/admin/kit/surface";
import { useNothingHidden } from "@/components/admin/kit/use-url-filters";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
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
import {
	filterOrders,
	hidesEveryOrder,
	showsOrderFilters,
} from "./order-filters";
import type { ExchangeOrder, QueueRow } from "./types";
import { ItemNames } from "./withdraw/item-strip";

export type { QueueRow } from "./types";

/** The metal or keys of a row, and the TF2 items the player picked (#524). */
function OrderedGoods({
	amount,
	count = 1,
	items = [],
	type,
}: Pick<QueueRow, "amount" | "items" | "type"> & { count?: number }) {
	return (
		<>
			{amount > 0 || items.length === 0 ? amountLabel(type, amount) : null}
			<ItemNames items={items} />
			{count > 1 ? <div>{count} orders</div> : null}
		</>
	);
}

/** A withdrawal's requirements by the last answers. The list never asks Steam. */
function RequirementNotes({ row }: { row: QueueRow }) {
	if (row.type !== "Withdraw Gems") {
		return null;
	}
	return (
		<div className="max-w-60 whitespace-normal text-xs">
			{row.unmet.length > 0 ? (
				<div className="text-destructive">
					Not met: {unmetRequirementsText(row.unmet)}
				</div>
			) : null}
			<div className="text-muted-foreground">
				{row.steamCheckedAt ? (
					<>
						Steam bans checked <RelativeTime date={row.steamCheckedAt} />.
					</>
				) : (
					"Steam bans not checked."
				)}{" "}
				Open "Mark delivered" before you send anything: it checks again.
			</div>
		</div>
	);
}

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
	const { filter, memory, setFilters } = useOrderFilters(false);
	useNothingHidden(memory, hidesEveryOrder(data?.items, filter));
	return (
		<QueryView
			data={data}
			empty={
				<EmptyState
					hint="No pending or failed delivery orders."
					icon={PackageIcon}
					title="Queue is empty"
				/>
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
														onAction={(a, confirmed) =>
															action.mutate({
																action: a,
																confirmed,
																target: { type: r.type, userId: r.user.id },
															})
														}
														pending={action.isPending}
														status={r.status}
														target={{ type: r.type, userId: r.user.id }}
														type={r.type}
													/>
													<Button
														aria-label={`Orders of ${r.user.name || r.user.steamId}`}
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
												<Person
													avatar={r.user.avatar}
													className="max-w-48"
													id={r.user.id}
													name={r.user.name}
													size="sm"
													steamId={r.user.steamId}
												/>
												<RequirementNotes row={r} />
											</TableCell>
											<TableCell>{r.type}</TableCell>
											<TableCell className="font-mono text-xs">
												<OrderedGoods
													amount={r.amount}
													count={r.count}
													items={r.items}
													type={r.type}
												/>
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
	const { filter, memory, setFilters } = useOrderFilters(true);
	useNothingHidden(memory, hidesEveryOrder(data?.orders, filter));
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
				const none = shown.orders.length === 0;
				return (
					<div className="space-y-4">
						<div className="flex flex-wrap items-center gap-3 rounded-lg bg-tint p-3">
							<Person
								avatar={shown.user.avatar}
								className="max-w-none flex-1"
								id={userId}
								name={shown.user.name}
								steamId={shown.user.steamId}
								sub={shown.user.steamId}
							/>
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
						{showsOrderFilters(shown.orders.length, filter) ? (
							<OrderFilterBar
								choices={userChoices(shown.orders)}
								filter={filter}
								onChange={setFilters}
								shown={rows.length}
								total={shown.orders.length}
							/>
						) : null}
						{none ? (
							<EmptyState
								hint="Orders this player places show here."
								icon={PackageIcon}
								title="No orders yet"
							/>
						) : null}
						<div className="rounded-lg bg-tint" hidden={none}>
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
												<OrderedGoods
													amount={o.items?.length ? 0 : o.amount}
													items={o.items}
													type={o.type}
												/>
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
															onAction={(a, confirmed) =>
																action.mutate({
																	action: a,
																	confirmed,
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
