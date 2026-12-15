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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, ShieldIcon, Undo2Icon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { Num } from "@/components/core/num";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { smallAvatar } from "@/lib/avatar";
import { formatNumber } from "@/lib/format";
import { ADMIN_ORDERS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { formatUtcDate, formatUtcDateTime } from "@/lib/utc";
import { SAMPLE_ORDER_QUEUE, SAMPLE_USER_ORDERS } from "./commerce-sample";
import { formatRefined, SCRAP_PER_REFINED } from "./format";
import { OrderStatusBadge } from "./item-visuals";
import type { ExchangeOrder, OrderStatus, OrderType } from "./types";
import { toastError } from "./use-api-error";

export interface QueueRow {
	amount: number;
	count: number;
	date: string;
	status: OrderStatus;
	type: OrderType;
	user: {
		avatar: string;
		gems: number;
		id: string;
		name: string;
		steamId: string;
		tradeUrl: string;
	};
}

type Action = "deliver" | "fail" | "refund";

const amountLabel = (type: OrderType, amount: number) =>
	type === "Withdraw Gems"
		? `${formatRefined(amount / SCRAP_PER_REFINED)} Ref (${formatNumber(amount)} scrap)`
		: `${formatNumber(amount)} ${type === "Buy Keys" ? "keys" : "ref"}`;

interface OrderTarget {
	orderId?: string;
	type?: OrderType;
	userId?: string;
}

function useOrderAction(onDone: () => void) {
	return useMutation({
		mutationFn: ({ action, target }: { action: Action; target: OrderTarget }) =>
			api.post<{ refundedGems: number; updated: number }>(
				`/api/commerce/admin/orders/${action}`,
				target
			),
		onError: (e) => toastError(e),
		onSuccess: (res) => {
			toast.success(
				`${res.updated} order(s) updated${res.refundedGems ? `, ${formatNumber(res.refundedGems)} gems refunded` : ""}`
			);
			onDone();
		},
	});
}

const ACTION_VERB: Record<Action, string> = {
	deliver: "Mark delivered",
	fail: "Mark failed",
	refund: "Refund",
};

/** What the action will touch, from the server (count, types, gems refunded). */
function ActionPreview({
	action,
	target,
}: {
	action: Action;
	target: OrderTarget;
}) {
	const { data, error } = useQuery({
		queryFn: () =>
			api.get<{ count: number; refundGems: number; types: string[] }>(
				"/api/commerce/admin/orders/preview",
				{ action, ...target }
			),
		queryKey: [...ADMIN_ORDERS_KEY, "preview", action, target],
		staleTime: 0,
	});
	if (error) {
		return <>Could not load the affected orders.</>;
	}
	if (!data) {
		return <>Counting the affected orders…</>;
	}
	return (
		<>
			{data.count} order(s) ({data.types.join(", ") || "none"}) will change.
			{action === "refund"
				? ` ${formatNumber(data.refundGems)} gems are refunded.`
				: ""}
			{action === "deliver"
				? " Only confirm once the items were actually sent."
				: ""}
		</>
	);
}

function OrderActionButton({
	action,
	disabled,
	icon,
	onConfirm,
	target,
	title,
}: {
	action: Action;
	disabled: boolean;
	icon: ReactNode;
	onConfirm: () => void;
	target: OrderTarget;
	title: string;
}) {
	const [open, setOpen] = useState(false);
	return (
		<ConfirmDialog
			confirmLabel={ACTION_VERB[action]}
			description={
				open ? <ActionPreview action={action} target={target} /> : null
			}
			destructive={action !== "deliver"}
			onConfirm={onConfirm}
			onOpenChange={setOpen}
			open={open}
			title={`${ACTION_VERB[action]}?`}
			trigger={
				<Button
					aria-label={title}
					disabled={disabled}
					size="icon-sm"
					title={title}
					variant={action === "refund" ? "destructive" : "outline"}
				/>
			}
		>
			{icon}
		</ConfirmDialog>
	);
}

function ActionButtons({
	onAction,
	pending,
	status,
	target,
	type,
}: {
	onAction: (a: Action) => void;
	pending: boolean;
	status: OrderStatus;
	target: OrderTarget;
	type: OrderType;
}) {
	const refundsGems = type === "Withdraw Gems";
	return (
		<div className="flex gap-1">
			<OrderActionButton
				action="deliver"
				disabled={pending}
				icon={<CheckIcon />}
				onConfirm={() => onAction("deliver")}
				target={target}
				title="Mark delivered"
			/>
			<OrderActionButton
				action="fail"
				disabled={pending || status !== "pending"}
				icon={<XIcon />}
				onConfirm={() => onAction("fail")}
				target={target}
				title="Mark failed (no refund)"
			/>
			<OrderActionButton
				action="refund"
				disabled={pending}
				icon={<Undo2Icon />}
				onConfirm={() => onAction("refund")}
				target={target}
				title={
					refundsGems
						? "Failed + refund gems"
						: "Mark refunded (no gems to return)"
				}
			/>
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
			{(queue) => (
				<div className="rounded-lg border">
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
							{queue.items.map((r) => (
								<TableRow key={`${r.user.id}-${r.type}`}>
									<TableCell>
										<div className="flex gap-1">
											<ActionButtons
												onAction={(a) =>
													action.mutate({
														action: a,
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
									<TableCell>{formatUtcDate(r.date)}</TableCell>
									<TableCell>
										<a
											className="flex items-center gap-2 hover:underline"
											href={`https://steamcommunity.com/profiles/${r.user.steamId}`}
											rel="noopener noreferrer"
											target="_blank"
										>
											<Avatar className="size-6">
												<AvatarImage alt="" src={smallAvatar(r.user.avatar)} />
												<ClassAvatarFallback seed={r.user.name} />
											</Avatar>
											<span className="max-w-40 truncate">{r.user.name}</span>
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
			)}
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
			{(shown) => (
				<div className="space-y-4">
					<div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
						<Avatar className="size-10">
							<AvatarImage alt="" src={smallAvatar(shown.user.avatar)} />
							<ClassAvatarFallback seed={shown.user.name} />
						</Avatar>
						<div className="flex-1">
							<p className="font-medium">{shown.user.name}</p>
							<p className="font-mono text-muted-foreground text-xs">
								{shown.user.steamId}
							</p>
						</div>
						<p className="font-mono text-sm">
							<Num value={shown.user.gems} /> gems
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
					<div className="rounded-lg border">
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
								{shown.orders.map((o) => (
									<TableRow key={o.id}>
										<TableCell>{formatUtcDateTime(o.date)}</TableCell>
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
														onAction={(a) =>
															action.mutate({
																action: a,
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
			)}
		</QueryView>
	);
}
