"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";

import type { AdminKeyOrder, AdminKeyPayment } from "../types";
import {
	canClose,
	canFulfil,
	canRevoke,
	refundSummary,
	STATUS_VARIANT,
} from "./admin-rules";

/** Name over SteamID64, the player column of both tabs. */
export function PlayerCell({ row }: { row: AdminKeyOrder | AdminKeyPayment }) {
	return (
		<>
			<div className="font-medium">{row.user.name || "—"}</div>
			<div className="text-muted-foreground font-mono text-xs">
				{row.steamId}
			</div>
		</>
	);
}

/** Status badge plus the stuck and refunded flags and the last decline. */
export function OrderStatus({ order }: { order: AdminKeyOrder }) {
	return (
		<>
			<Badge variant={STATUS_VARIANT[order.status]}>{order.status}</Badge>{" "}
			{order.stuck ? <Badge variant="destructive">stuck</Badge> : null}
			{order.refundedAt ? <Badge variant="destructive">refunded</Badge> : null}
			{order.lastDecline ? (
				<div className="text-muted-foreground text-xs">
					last {order.lastDecline.kind}: {order.lastDecline.code}
				</div>
			) : null}
		</>
	);
}

export function OrderActions({
	order,
	onClose,
	onFulfil,
}: {
	onClose: () => void;
	onFulfil: () => void;
	order: AdminKeyOrder;
}) {
	return (
		<>
			{canFulfil(order.status) ? (
				<Button onClick={onFulfil} size="sm" variant="outline">
					Manual fulfil
				</Button>
			) : null}
			{canClose(order.status) ? (
				<Button onClick={onClose} size="sm" variant="ghost">
					Close
				</Button>
			) : null}
		</>
	);
}

export function RefundState({ payment }: { payment: AdminKeyPayment }) {
	const { refund } = payment;
	if (!refund) {
		return <>—</>;
	}
	const { badge, revoked } = refundSummary(refund);
	return (
		<span title={refund.note}>
			<Badge variant="destructive">{badge}</Badge> {revoked}
		</span>
	);
}

export function PaymentActions({
	payment,
	onFlag,
	onRevoke,
}: {
	onFlag: () => void;
	onRevoke: () => void;
	payment: AdminKeyPayment;
}) {
	if (!payment.refund) {
		return (
			<Button onClick={onFlag} size="sm" variant="ghost">
				Flag refund
			</Button>
		);
	}
	return canRevoke(payment) ? (
		<Button onClick={onRevoke} size="sm" variant="ghost">
			Revoke Titan+
		</Button>
	) : null;
}
