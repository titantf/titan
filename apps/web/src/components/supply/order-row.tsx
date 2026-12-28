"use client";

import type { SupplyOrder } from "@hype/contracts/supply";
import { cn } from "@hype/ui/lib/utils";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { ViewerDate } from "@/components/core/viewer-date";
import { GotItems } from "@/components/inventory/got-items";
import { RelativeTime } from "@/components/site/relative-time";

import { DeliveryTrack } from "./delivery-track";
import { linesLabel, ORDER_STATUS_LABEL } from "./format";
import { useMomentLabels } from "./moment-label";
import { TimeLeft } from "./time-left";

const STATUS_TONE: Record<SupplyOrder["status"], string> = {
	cancelled: "bg-tint-strong text-muted-foreground",
	delivered: "bg-success/15 text-success",
	failed: "bg-warning/15 text-warning",
	queued: "bg-brand/15 text-brand-text",
	refunded: "bg-tint-strong text-muted-foreground",
};

/** What the closed states did with the money, in words. */
function Outcome({ order }: { order: SupplyOrder }) {
	const amount = (
		<CurrencyAmount amount={order.price} currency={order.currency} />
	);
	if (order.status === "cancelled") {
		return (
			<p className="text-muted-foreground text-sm">
				You cancelled it. {amount} went back to your balance.
			</p>
		);
	}
	if (order.status === "refunded") {
		return (
			<p className="text-muted-foreground text-sm">
				This order was refunded. {amount} went back to your balance.
			</p>
		);
	}
	return (
		<p className="text-muted-foreground text-sm">
			Staff stopped this delivery. They will deliver it or refund {amount}.
		</p>
	);
}

/**
 * One supply order. A waiting order is drawn as a delivery: its crate on the
 * track, when it was ordered on the left, when it arrives on the right, and
 * Cancel while it can still be taken back.
 */
export function OrderRow({
	order,
	serverNow,
	onCancel,
	onArrive,
	cancelling,
}: {
	order: SupplyOrder;
	/** `now` of the response that carried the order. */
	serverNow: string;
	onCancel: (order: SupplyOrder) => void;
	/** The countdown of a waiting order reached zero: refetch. */
	onArrive?: () => void;
	cancelling: boolean;
}) {
	const { moment } = useMomentLabels();
	const travelling = order.status === "queued" || order.status === "delivered";
	const amount = (
		<CurrencyAmount amount={order.price} currency={order.currency} />
	);
	return (
		<li className="space-y-3 rounded-xl bg-card p-3 sm:p-4">
			<div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
				<div className="min-w-0 space-y-0.5">
					<p className="font-display font-extrabold text-lg uppercase leading-none">
						{order.title}
					</p>
					<p className="text-muted-foreground text-sm">
						{linesLabel(order.items)}
					</p>
					<p className="text-muted-foreground text-sm">
						{amount}
						{order.recipient ? `, a gift for ${order.recipient.name}` : ""}
					</p>
				</div>
				<div className="flex items-center gap-2">
					<span
						className={cn(
							"rounded-full px-2 py-0.5 font-medium text-xs",
							STATUS_TONE[order.status]
						)}
					>
						{ORDER_STATUS_LABEL[order.status]}
					</span>
					{order.cancellable ? (
						<ConfirmButton
							confirmLabel="Cancel order"
							description={
								<>
									{amount} goes back to your balance at once. The order is
									removed from the delivery queue and nothing arrives.
								</>
							}
							destructive
							disabled={cancelling}
							onConfirm={() => onCancel(order)}
							title={`Cancel ${order.title}?`}
						>
							Cancel
						</ConfirmButton>
					) : null}
				</div>
			</div>
			{travelling ? (
				<div className="space-y-1.5">
					<DeliveryTrack now={Date.parse(serverNow)} order={order} />
					<div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
						<p className="text-muted-foreground">
							<span className="sr-only">Ordered </span>
							<ViewerDate at={order.orderedAt} format="time" />
						</p>
						{order.status === "queued" ? (
							<p className="text-right">
								Arrives in{" "}
								<TimeLeft
									className="font-semibold"
									doneLabel="a moment"
									onDone={onArrive}
									serverNow={serverNow}
									to={order.deliverAt}
								/>
								<span className="sr-only"> ({moment(order.deliverAt)})</span>
							</p>
						) : (
							<p className="text-right font-medium text-success">
								<RelativeTime
									date={order.deliveredAt ?? order.deliverAt}
									prefix="Arrived"
									withTitle
								/>
							</p>
						)}
					</div>
					{order.got.length > 0 ? (
						<div className="flex flex-wrap gap-2 pt-1.5">
							<GotItems items={order.got} size="sm" />
						</div>
					) : null}
				</div>
			) : (
				<Outcome order={order} />
			)}
		</li>
	);
}
