"use client";

import { Skeleton } from "@hype/ui/components/skeleton";

import type { TradebotConfig } from "../types";
import {
	FulfilledOrder,
	HeldOrder,
	ProcessingOrder,
	Unavailable,
} from "./order-status-cards";
import { PendingOrder } from "./pending-order";
import { PlanPicker } from "./plan-picker";
import { useKeyOrder } from "./use-key-order";
import type { IntakeState } from "./view";
import { OPEN_STATUSES } from "./view";

/** A signed-in player's Keys tab: the open order's state, or the plan picker. */
export function KeyOrderPanel({
	config,
	firstTimeOffer,
	intake,
}: {
	config: TradebotConfig;
	firstTimeOffer: boolean;
	intake: IntakeState;
}) {
	const { cancel, create, dismiss, isPending, visible: order } = useKeyOrder();

	if (isPending) {
		return <Skeleton className="h-64 w-full" />;
	}

	if (order) {
		if (order.status === "pending") {
			return (
				<PendingOrder
					cancelling={cancel.isPending}
					onCancel={() => cancel.mutate(order.id)}
					order={order}
					paused={intake === "paused"}
				/>
			);
		}
		if (order.status === "held") {
			return <HeldOrder order={order} />;
		}
		if (order.status === "accepted") {
			return <ProcessingOrder order={order} />;
		}
		if (order.status === "fulfilled") {
			return <FulfilledOrder onDone={() => dismiss(order.id)} order={order} />;
		}
	}

	if (intake !== "open") {
		return <Unavailable intake={intake} />;
	}
	return (
		<PlanPicker
			config={config}
			creating={create.isPending}
			firstTimeOffer={firstTimeOffer}
			notice={order && !OPEN_STATUSES.includes(order.status) ? order : null}
			onCreate={(months) => create.mutate(months)}
		/>
	);
}
