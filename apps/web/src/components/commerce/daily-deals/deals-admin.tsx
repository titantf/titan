"use client";

import {
	DAILY_SALE_LIMITS,
	type DailySaleDay,
	type DailySaleItemRef,
	type DailySalesAdmin,
} from "@hype/contracts/daily-sales";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { QueryError } from "@/components/site/query-state";
import {
	ItemLine,
	itemName,
} from "@/components/supply/admin/rotation/item-line";
import {
	dateLabel,
	dayLabel,
	daysFrom,
	longDayLabel,
	planIds,
} from "@/components/supply/admin/rotation/rotation-format";
import { TimeLeft } from "@/components/supply/time-left";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";

import { PlanDialog, useSavePlan } from "./deals-plan";
import { DealsSettings } from "./deals-settings";
import { DEALS_API, useDailyDeals, useDealsWrite } from "./use-daily-deals";

/** Replace today's deals, after a question: prices change at once. */
function NewSetButton() {
	const [open, setOpen] = useState(false);
	const attempt = useAttemptKey();
	const roll = useDealsWrite(
		() =>
			api
				.post<DailySalesAdmin>(
					`${DEALS_API}/reroll`,
					{},
					{ idempotencyKey: attempt.keyFor("reroll") }
				)
				.then(
					(view) => {
						attempt.reset();
						return view;
					},
					(error: unknown) => {
						attempt.settle(error);
						throw error;
					}
				),
		() => "Today has a new set of deals"
	);
	return (
		<>
			<Button onClick={() => setOpen(true)} variant="outline">
				Pick a new set
			</Button>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Pick a new set for today?</DialogTitle>
						<DialogDescription>
							Today's discounts end now and other items go on sale until 00:00
							UTC. The pins and skips planned for today are used.
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button onClick={() => setOpen(false)} variant="outline">
							Cancel
						</Button>
						<Button
							busy={roll.isPending}
							onClick={() =>
								roll.mutate(undefined, { onSuccess: () => setOpen(false) })
							}
						>
							Pick a new set
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}

/** What was on sale on the days before today. */
function LastDays({ days, today }: { days: DailySaleDay[]; today: string }) {
	if (days.length === 0) {
		return null;
	}
	return (
		<details className="rounded-lg bg-tint p-2">
			<summary className="cursor-pointer select-none font-medium text-sm">
				Last 7 days
			</summary>
			<div className="mt-2 space-y-3">
				{days.map((day) => (
					<div className="space-y-0.5" key={day.day}>
						<p className="font-medium text-xs">{dayLabel(day.day, today)}</p>
						<p className="text-muted-foreground text-sm">
							{day.picks.length === 0
								? "No deals"
								: day.picks
										.map((pick) => `${itemName(pick)} ${pick.percent}% off`)
										.join(", ")}
						</p>
					</div>
				))}
			</div>
		</details>
	);
}

/** Today's deals as the shop has them, and the days before. */
function Today({
	view,
	onExpire,
}: {
	view: DailySalesAdmin;
	onExpire: () => void;
}) {
	const { day, endsAt, items, now } = view.today;
	const row = view.history.find((d) => d.day === day);
	const pinned = new Set(
		row?.picks.filter((pick) => pick.pinned).map((pick) => pick.id)
	);
	return (
		<section className="space-y-4 rounded-xl bg-card p-4">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h3 className="font-semibold text-base">Today's deals</h3>
					<p className="text-muted-foreground text-sm">
						{dateLabel(day)} (UTC). The next day starts in{" "}
						<TimeLeft
							doneLabel="a moment"
							key={endsAt}
							onDone={onExpire}
							serverNow={now}
							to={endsAt}
						/>
						.
					</p>
				</div>
				{view.settings.enabled ? <NewSetButton /> : null}
			</div>
			{items.length > 0 ? (
				<ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
					{items.map((item) => (
						<li className="rounded-lg bg-tint p-2" key={item.id}>
							<ItemLine item={item}>
								<p className="text-xs tabular-nums">
									<CurrencyAmount amount={item.salePrice} currency="credits" />,{" "}
									{Math.round(item.sale * 100)}% off
									{pinned.has(item.id) ? ", pinned" : ""}
								</p>
							</ItemLine>
						</li>
					))}
				</ul>
			) : (
				<p className="rounded-lg bg-tint p-3 text-muted-foreground text-sm">
					{view.settings.enabled
						? "No deal is running right now."
						: "The daily deals are off: the shop shows no deals shelf."}
				</p>
			)}
			<LastDays days={view.history.filter((d) => d.day !== day)} today={day} />
		</section>
	);
}

function Names({ label, items }: { label: string; items: DailySaleItemRef[] }) {
	return items.length === 0 ? null : (
		<p className="text-sm">
			<span className="text-muted-foreground">{label}: </span>
			{items.map(itemName).join(", ")}
		</p>
	);
}

/** Pins and skips per day, from today to 14 days ahead. */
function Plans({ view }: { view: DailySalesAdmin }) {
	const [editing, setEditing] = useState<string | null>(null);
	const save = useSavePlan();
	const today = view.today.day;
	const days = daysFrom(today, DAILY_SALE_LIMITS.planDays);
	const planned = new Set(view.plans.map((plan) => plan.day));
	// Tomorrow first: a plan for today needs a new set to take effect.
	const free = days.slice(1).find((day) => !planned.has(day)) ?? today;
	return (
		<section className="space-y-4 rounded-xl bg-card p-4">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h3 className="font-semibold text-base">Day plans</h3>
					<p className="text-muted-foreground text-sm">
						Pin an item to put it on sale on a day, or skip it that day. Plan up
						to {DAILY_SALE_LIMITS.planDays} days ahead.
					</p>
				</div>
				<Button onClick={() => setEditing(free)}>Plan a day</Button>
			</div>
			{view.plans.length === 0 ? (
				<p className="rounded-lg bg-tint p-3 text-muted-foreground text-sm">
					No day is planned: every day's deals are picked at random.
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
									{longDayLabel(plan.day, today)}
								</p>
								<Names items={plan.pins} label="Pinned" />
								<Names items={plan.skips} label="Skipped" />
							</div>
							<div className="ml-auto flex gap-1.5">
								<Button
									aria-label={`Edit ${dateLabel(plan.day)}`}
									onClick={() => setEditing(plan.day)}
									size="sm"
									variant="outline"
								>
									Edit
								</Button>
								<Button
									aria-label={`Clear ${dateLabel(plan.day)}`}
									busy={save.isPending}
									onClick={() =>
										save.mutate({
											day: plan.day,
											pins: [],
											seen: planIds(plan),
											skips: [],
										})
									}
									size="sm"
									variant="ghost"
								>
									Clear
								</Button>
							</div>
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

/**
 * The shop's daily deals (#1423) for staff: what is on sale today, the
 * settings, and pins and skips per day.
 */
export function DealsAdmin() {
	const deals = useDailyDeals();
	const [resets, setResets] = useState(0);
	const view = deals.data;
	const reload = () => {
		deals.refetch();
	};
	return (
		<section
			aria-labelledby="daily-deals"
			className="scroll-mt-20 space-y-4"
			id="deals"
		>
			<div>
				<h2 className="font-semibold text-lg" id="daily-deals">
					Daily deals
				</h2>
				<p className="text-muted-foreground text-sm">
					Shop items on sale for one day, on the first shelf of the shop.
				</p>
			</div>
			{deals.isPending ? <Skeleton className="h-96 w-full rounded-xl" /> : null}
			{deals.error && !view ? (
				<QueryError
					error={deals.error}
					onRetry={reload}
					title="Couldn't load the daily deals"
				/>
			) : null}
			{view ? (
				<>
					<Today onExpire={reload} view={view} />
					<DealsSettings
						categories={view.categories}
						key={resets}
						onReset={() => setResets((n) => n + 1)}
						settings={view.settings}
					/>
					<Plans view={view} />
				</>
			) : null}
		</section>
	);
}
