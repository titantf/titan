"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import { useState } from "react";
import { QueryError } from "@/components/site/query-state";

import type { OrdersOfferFilter } from "../orders-queue";
import { DayPlans } from "./day-plans";
import { PoolEditor } from "./pool-editor";
import { clockSkew } from "./rotation-format";
import { SettingsForm } from "./settings-form";
import { TodayPanel } from "./today-panel";
import { useRotation } from "./use-rotation";

/**
 * Admin > Supply > Daily rotation: today's drop with its sales, the settings,
 * the drop pool and the day plans.
 */
export function RotationTab({
	onBuyers,
}: {
	/** Open the order queue on the orders of one pick. */
	onBuyers: (offer: OrdersOfferFilter) => void;
}) {
	const rotation = useRotation();
	const [resets, setResets] = useState(0);
	const view = rotation.data;
	if (rotation.isPending) {
		return <Skeleton className="h-96 w-full rounded-xl" />;
	}
	if (!view) {
		return (
			<QueryError
				error={rotation.error}
				onRetry={() => rotation.refetch()}
				title="Couldn't load the daily rotation"
			/>
		);
	}
	return (
		<div className="space-y-4">
			<TodayPanel
				onBuyers={onBuyers}
				skew={clockSkew(view.now, rotation.dataUpdatedAt)}
				view={view}
			/>
			<SettingsForm
				key={`${JSON.stringify(view.settings)}-${resets}`}
				onReset={() => setResets((n) => n + 1)}
				settings={view.settings}
			/>
			<PoolEditor view={view} />
			<DayPlans view={view} />
		</div>
	);
}
