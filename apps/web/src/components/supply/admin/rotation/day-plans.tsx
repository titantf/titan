"use client";

import {
	SUPPLY_DROP_LIMITS,
	type SupplyDropAdmin,
	type SupplyDropItemRef,
	type SupplyDropPlan,
	type SupplyDropPlanInput,
} from "@hype/contracts/supply-drop";
import { Button } from "@hype/ui/components/button";
import { useState } from "react";
import { api } from "@/lib/api-client";

import { itemName } from "./item-line";
import { PlanDialog } from "./plan-dialog";
import { dateLabel, daysFrom, longDayLabel, planIds } from "./rotation-format";
import { ROTATION_API, useRotationWrite } from "./use-rotation";

function Names({
	label,
	items,
}: {
	label: string;
	items: SupplyDropItemRef[];
}) {
	if (items.length === 0) {
		return null;
	}
	return (
		<p className="text-sm">
			<span className="text-muted-foreground">{label}: </span>
			{items.map(itemName).join(", ")}
		</p>
	);
}

/**
 * Pins and skips per day, from today (until its rotation ran) to 14 days
 * ahead: the planned days, edit or clear one, plan another.
 */
export function DayPlans({ view }: { view: SupplyDropAdmin }) {
	const [editing, setEditing] = useState<string | null>(null);
	// Today can be planned only until its rotation ran.
	const days = daysFrom(view.today, SUPPLY_DROP_LIMITS.planDays).filter(
		(d) => d !== view.today || view.current === null
	);
	const open = new Set(days);
	const planned = new Set(view.plans.map((p) => p.day));
	const clear = useRotationWrite(
		(plan: SupplyDropPlan) =>
			api.put<SupplyDropAdmin>(`${ROTATION_API}/plans/${plan.day}`, {
				pins: [],
				seen: planIds(plan),
				skips: [],
			} satisfies SupplyDropPlanInput),
		(plan) => `Plan of ${dateLabel(plan.day)} cleared`
	);
	const firstFree = days.find((d) => !planned.has(d)) ?? days[0];
	return (
		<section className="space-y-4 rounded-xl bg-card p-4">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h3 className="font-semibold text-base">Day plans</h3>
					<p className="text-muted-foreground text-sm">
						Pin an item to put it in a day's rotation, or skip it that day. Plan
						up to {SUPPLY_DROP_LIMITS.planDays} days ahead.
					</p>
				</div>
				{firstFree ? (
					<Button onClick={() => setEditing(firstFree)}>Plan a day</Button>
				) : null}
			</div>
			{view.plans.length === 0 ? (
				<p className="rounded-lg bg-tint p-3 text-muted-foreground text-sm">
					No day is planned: every rotation picks at random.
				</p>
			) : (
				<ul className="space-y-1.5">
					{view.plans.map((plan) => (
						<li
							className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-tint p-2"
							key={plan.day}
						>
							<div className="min-w-0 space-y-0.5">
								<p className="font-medium text-sm">
									{longDayLabel(plan.day, view.today)}
								</p>
								<Names items={plan.pins} label="Pinned" />
								<Names items={plan.skips} label="Skipped" />
							</div>
							{open.has(plan.day) ? (
								<div className="ml-auto flex gap-1.5">
									<Button
										onClick={() => setEditing(plan.day)}
										size="sm"
										variant="outline"
									>
										Edit
									</Button>
									<Button
										busy={clear.isPending}
										onClick={() => clear.mutate(plan)}
										size="sm"
										variant="ghost"
									>
										Clear
									</Button>
								</div>
							) : (
								<span className="ml-auto text-muted-foreground text-xs">
									Used by today's rotation
								</span>
							)}
						</li>
					))}
				</ul>
			)}
			{editing ? (
				<PlanDialog
					days={days}
					initialDay={editing}
					key={editing}
					onClose={() => setEditing(null)}
					view={view}
				/>
			) : null}
		</section>
	);
}
