"use client";

// Staff actions on exchange orders (deliver, fail, refund) with a server
// preview of what each one touches, shared by the queue and the per-player view.
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckIcon, Undo2Icon, XIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { ADMIN_ORDERS_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";
import { formatRefined, SCRAP_PER_REFINED } from "./format";
import type { OrderStatus, OrderType } from "./types";
import { toastError } from "./use-api-error";

type Action = "deliver" | "fail" | "refund";

export const amountLabel = (type: OrderType, amount: number) =>
	type === "Withdraw Gems"
		? `${formatRefined(amount / SCRAP_PER_REFINED)} Ref (${formatNumber(amount)} scrap)`
		: `${formatNumber(amount)} ${type === "Buy Keys" ? "keys" : "ref"}`;

interface OrderTarget {
	orderId?: string;
	type?: OrderType;
	userId?: string;
}

/** A withdrawal the trade bot may have made an offer for. */
interface SteamCheck {
	id: string;
	offerIds: string[];
	reason: string | null;
}

interface OrdersPreview {
	count: number;
	refundGems: number;
	steamCheck: SteamCheck[];
	types: string[];
}

export function useOrderAction(onDone: () => void) {
	return useMutation({
		mutationFn: ({
			action,
			checkedOnSteam,
			target,
		}: {
			action: Action;
			checkedOnSteam: boolean;
			target: OrderTarget;
		}) =>
			api.post<{ refundedGems: number; updated: number }>(
				`/api/commerce/admin/orders/${action}`,
				checkedOnSteam ? { ...target, checkedOnSteam } : target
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
function previewText(
	action: Action,
	data: OrdersPreview | undefined,
	failed: boolean
): ReactNode {
	if (!data) {
		return failed
			? "Could not load the affected orders."
			: "Counting the affected orders…";
	}
	return (
		<>
			{data.count} order(s) ({data.types.join(", ") || "none"}) will change.
			{action === "refund" ? (
				<>
					{" "}
					<CurrencyAmount amount={data.refundGems} currency="gems" /> are
					refunded.
				</>
			) : null}
			{action === "deliver"
				? " Only confirm once the items were actually sent."
				: null}
		</>
	);
}

/** The bot may have sent something already: staff look on Steam first. */
function SteamCheckField({
	checked,
	checks,
	onChange,
}: {
	checked: boolean;
	checks: SteamCheck[];
	onChange: (checked: boolean) => void;
}) {
	const id = useId();
	return (
		<div className="space-y-2 rounded-lg bg-tint p-3 text-sm">
			<p>
				The trade bot may have made an offer for{" "}
				{checks.length === 1 ? "this withdrawal" : "these withdrawals"}. Look at
				the bot's sent offers on Steam: none may be open or accepted.
			</p>
			<ul className="max-h-32 space-y-1 overflow-y-auto text-muted-foreground text-xs">
				{checks.map((c) => (
					<li key={c.id}>
						{c.offerIds.length > 0
							? `Offer ${c.offerIds.join(", ")}`
							: "Offer number unknown"}
						{c.reason ? ` (${c.reason})` : ""}
					</li>
				))}
			</ul>
			<label className="flex items-center gap-2" htmlFor={id}>
				<Checkbox
					checked={checked}
					id={id}
					onCheckedChange={(next) => onChange(next === true)}
				/>
				I checked on Steam
			</label>
		</div>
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
	onConfirm: (checkedOnSteam: boolean) => void;
	target: OrderTarget;
	title: string;
}) {
	const [open, setOpen] = useState(false);
	const [checked, setChecked] = useState(false);
	const { data, error } = useQuery({
		enabled: open,
		queryFn: () =>
			api.get<OrdersPreview>("/api/commerce/admin/orders/preview", {
				action,
				...target,
			}),
		queryKey: [...ADMIN_ORDERS_KEY, "preview", action, target],
		staleTime: 0,
	});
	const checks = data?.steamCheck ?? [];
	return (
		<ConfirmDialog
			body={
				checks.length > 0 ? (
					<SteamCheckField
						checked={checked}
						checks={checks}
						onChange={setChecked}
					/>
				) : null
			}
			confirmDisabled={checks.length > 0 && !checked}
			confirmLabel={ACTION_VERB[action]}
			description={previewText(action, data, Boolean(error))}
			destructive={action !== "deliver"}
			onConfirm={() => onConfirm(checks.length > 0 && checked)}
			onOpenChange={(next) => {
				setOpen(next);
				setChecked(false);
			}}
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
	onAction: (action: Action, checkedOnSteam: boolean) => void;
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
				onConfirm={(checked) => onAction("deliver", checked)}
				target={target}
				title="Mark delivered"
			/>
			<OrderActionButton
				action="fail"
				disabled={pending || status !== "pending"}
				icon={<XIcon />}
				onConfirm={(checked) => onAction("fail", checked)}
				target={target}
				title="Mark failed (no refund)"
			/>
			<OrderActionButton
				action="refund"
				disabled={pending}
				icon={<Undo2Icon />}
				onConfirm={(checked) => onAction("refund", checked)}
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
