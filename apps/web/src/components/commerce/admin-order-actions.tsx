"use client";

// Staff actions on exchange orders (deliver, fail, refund) with a server
// preview of what each one touches, shared by the queue and the per-player view.
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckIcon, Undo2Icon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import { formatRefined, SCRAP_PER_REFINED } from "./format";
import type { OrderStatus, OrderType } from "./types";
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

export type Action = "deliver" | "fail" | "refund";

export const amountLabel = (type: OrderType, amount: number) =>
	type === "Withdraw Gems"
		? `${formatRefined(amount / SCRAP_PER_REFINED)} Ref (${formatNumber(amount)} scrap)`
		: `${formatNumber(amount)} ${type === "Buy Keys" ? "keys" : "ref"}`;

export interface OrderTarget {
	orderId?: string;
	type?: OrderType;
	userId?: string;
}

export function useOrderAction(onDone: () => void) {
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
		queryKey: ["commerce", "admin", "orders", "preview", action, target],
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

export function ActionButtons({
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
