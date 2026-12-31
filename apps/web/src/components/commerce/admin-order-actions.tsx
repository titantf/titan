"use client";

// Staff actions on exchange orders (deliver, fail, refund) with a server
// preview of what each one touches, shared by the queue and the per-player view.
import type { BotMetalTrade } from "@hype/contracts/bot-exchange";
import {
	unmetRequirementsText,
	type WithdrawalRequirementFacts,
} from "@hype/contracts/withdrawal-limits";
import type { MetalLookup } from "@hype/contracts/withdrawal-requirements";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, Undo2Icon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { ADMIN_ORDERS_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";
import { formatRefined, SCRAP_PER_REFINED } from "./format";
import { MetalTradesField, openTrades } from "./metal-trades";
import { MustConfirm } from "./must-confirm";
import { cardRefundNote, previewReady } from "./order-preview";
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
	/** The player accepted the offer. */
	accepted?: boolean;
	id: string;
	offerIds: string[];
	reason: string | null;
}

/** A withdrawal whose player does not meet the requirements now. */
interface UnmetWithdrawal {
	id: string;
	missing: WithdrawalRequirementFacts[];
}

interface OrdersPreview {
	count: number;
	/** Steam can still take one of the metal trades back. */
	lookupTooEarly: boolean;
	metalTrades: BotMetalTrade[];
	orderIds: string[];
	refundGems: number;
	steamCheck: SteamCheck[];
	types: string[];
	unmet: UnmetWithdrawal[];
}

/** What the staff member confirmed in the dialog, for the server to check. */
export interface OrderConfirmations extends MetalLookup {
	checkedOnSteam: boolean;
	/** The orders the dialog counted: the server changes these or nothing. */
	seenOrderIds: string[];
	/** What was not met, by order, when staff ticked "Deliver it anyway". */
	seenRequirements: (Pick<WithdrawalRequirementFacts, "key" | "state"> & {
		orderId: string;
	})[];
}

export function useOrderAction(onDone: () => void) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({
			action,
			confirmed,
			target,
		}: {
			action: Action;
			confirmed: OrderConfirmations;
			target: OrderTarget;
		}) =>
			api.post<{ refundedGems: number; updated: number }>(
				`/api/commerce/admin/orders/${action}`,
				{ ...target, ...confirmed }
			),
		onError: (e) => {
			toastError(e);
			// The refusal may be about a list that is out of date.
			queryClient.invalidateQueries({ queryKey: ADMIN_ORDERS_KEY });
		},
		onSuccess: (res) => {
			toast.success(
				`${res.updated} order(s) updated${res.refundedGems ? `, ${formatNumber(res.refundedGems)} gems refunded` : ""}`
			);
			onDone();
		},
	});
}

/** What is not met of each order, as the server compares it. */
const requirementsShown = (
	unmet: UnmetWithdrawal[]
): OrderConfirmations["seenRequirements"] =>
	unmet.flatMap(({ id, missing }) =>
		missing.map(({ key, state }) => ({ key, orderId: id, state }))
	);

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
	if (failed) {
		return "Could not load the affected orders. Close this and try again.";
	}
	if (!data) {
		return "Counting the affected orders…";
	}
	const cardNote = action === "refund" ? cardRefundNote(data.types) : null;
	return (
		<>
			{data.count} order(s) ({data.types.join(", ") || "none"}) will change.
			{action === "refund" && (data.refundGems > 0 || !cardNote) ? (
				<>
					{" "}
					<CurrencyAmount amount={data.refundGems} currency="gems" /> are
					refunded.
				</>
			) : null}
			{cardNote ? ` ${cardNote}` : null}
			{action === "deliver"
				? " Only confirm once the items were actually sent."
				: null}
		</>
	);
}

/** The player does not meet the requirements: staff say that they saw it. */
function UnmetField({
	checked,
	onChange,
	unmet,
}: {
	checked: boolean;
	onChange: (checked: boolean) => void;
	unmet: UnmetWithdrawal[];
}) {
	const lines = [
		...new Set(unmet.map((u) => unmetRequirementsText(u.missing))),
	];
	return (
		<MustConfirm
			checked={checked}
			label="Deliver it anyway"
			onChange={onChange}
		>
			<p>
				{unmet.length === 1
					? "This player does not meet the withdrawal requirements:"
					: `This player does not meet the requirements for ${unmet.length} withdrawals:`}
			</p>
			<ul className="max-h-32 space-y-1 overflow-y-auto text-destructive text-xs">
				{lines.map((line) => (
					<li key={line}>{line}</li>
				))}
			</ul>
			<p className="text-muted-foreground text-xs">
				Delivering it anyway is written to the staff log.
			</p>
		</MustConfirm>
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
	const accepted = checks.filter((c) => c.accepted).length;
	const others = checks.length - accepted;
	return (
		<MustConfirm
			checked={checked}
			label="I checked on Steam"
			onChange={onChange}
		>
			{others > 0 ? (
				<p>
					The trade bot may have made an offer for{" "}
					{others === 1 ? "this withdrawal" : "these withdrawals"}. Look at the
					bot's sent offers on Steam: none may be open or accepted.
				</p>
			) : null}
			{accepted > 0 ? (
				<p>
					The player accepted the bot's offer. Look on Steam how that trade
					ended. Give the gems back only when it failed or was taken back and
					the items are with the bot again.
				</p>
			) : null}
			<ul className="max-h-32 space-y-1 overflow-y-auto text-muted-foreground text-xs">
				{checks.map((c) => (
					<li key={c.id}>
						{c.offerIds.length > 0
							? `Offer ${c.offerIds.join(", ")}`
							: "Offer number unknown"}
						{c.accepted ? ", accepted" : ""}
						{c.reason ? ` (${c.reason})` : ""}
					</li>
				))}
			</ul>
		</MustConfirm>
	);
}

function OrderActionButton({
	action,
	disabled = false,
	icon,
	onConfirm,
	pending,
	target,
	title,
}: {
	action: Action;
	disabled?: boolean;
	icon: ReactNode;
	onConfirm: (confirmed: OrderConfirmations) => void;
	/** One of the order's actions is being saved. */
	pending: boolean;
	target: OrderTarget;
	title: string;
}) {
	const [open, setOpen] = useState(false);
	const [checked, setChecked] = useState(false);
	/** The requirements staff ticked. A newer list has to be ticked again. */
	const [ticked, setTicked] = useState<string | null>(null);
	const [note, setNote] = useState("");
	/** The metal orders staff ticked, the same way. */
	const [metalTicked, setMetalTicked] = useState<string | null>(null);
	const { data, error, isFetching } = useQuery({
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
	const unmet = data?.unmet ?? [];
	const shown = JSON.stringify(unmet);
	const override = ticked === shown;
	const metalTrades = data?.metalTrades ?? [];
	const tooEarly = data?.lookupTooEarly ?? false;
	const toLookUp = openTrades(metalTrades).map((t) => t.orderId);
	const metalStillThere = metalTicked === toLookUp.join();
	const lookedUp = metalStillThere && note.trim().length >= MIN_REASON_LENGTH;
	const unconfirmed =
		(checks.length > 0 && !checked) ||
		(unmet.length > 0 && !override) ||
		tooEarly ||
		(toLookUp.length > 0 && !lookedUp);
	return (
		<ConfirmDialog
			body={
				<div className="space-y-2 empty:hidden">
					{checks.length > 0 ? (
						<SteamCheckField
							checked={checked}
							checks={checks}
							onChange={setChecked}
						/>
					) : null}
					{unmet.length > 0 ? (
						<UnmetField
							checked={override}
							onChange={(next) => setTicked(next ? shown : null)}
							unmet={unmet}
						/>
					) : null}
					{metalTrades.length > 0 ? (
						<MetalTradesField
							checked={metalStillThere}
							note={note}
							onChange={(next) => setMetalTicked(next ? toLookUp.join() : null)}
							onNote={setNote}
							tooEarly={tooEarly}
							trades={metalTrades}
						/>
					) : null}
				</div>
			}
			confirmDisabled={
				unconfirmed ||
				!previewReady({ data, failed: Boolean(error), loading: isFetching })
			}
			confirmLabel={ACTION_VERB[action]}
			description={previewText(action, data, Boolean(error))}
			destructive={action !== "deliver"}
			onConfirm={() =>
				onConfirm({
					checkedOnSteam: checked,
					...(toLookUp.length > 0
						? { lookupNote: note.trim(), metalStillThere: toLookUp }
						: {}),
					seenOrderIds: data?.orderIds ?? [],
					seenRequirements: override ? requirementsShown(unmet) : [],
				})
			}
			onOpenChange={(next) => {
				setOpen(next);
				setChecked(false);
				setTicked(null);
				setNote("");
				setMetalTicked(null);
			}}
			open={open}
			title={`${ACTION_VERB[action]}?`}
			trigger={
				<Button
					aria-label={title}
					busy={pending}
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
	onAction: (action: Action, confirmed: OrderConfirmations) => void;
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
				icon={<CheckIcon />}
				onConfirm={(confirmed) => onAction("deliver", confirmed)}
				pending={pending}
				target={target}
				title="Mark delivered"
			/>
			<OrderActionButton
				action="fail"
				disabled={status !== "pending"}
				icon={<XIcon />}
				onConfirm={(confirmed) => onAction("fail", confirmed)}
				pending={pending}
				target={target}
				title="Mark failed (no refund)"
			/>
			<OrderActionButton
				action="refund"
				icon={<Undo2Icon />}
				onConfirm={(confirmed) => onAction("refund", confirmed)}
				pending={pending}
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
