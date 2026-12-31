"use client";

import {
	DAILY_SALE_LIMITS,
	type DailySaleItemRef,
	type DailySalePlanInput,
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
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import { XIcon } from "lucide-react";
import { useId, useState } from "react";

import {
	ItemLine,
	itemName,
} from "@/components/supply/admin/rotation/item-line";
import {
	dateLabel,
	longDayLabel,
	planIds,
} from "@/components/supply/admin/rotation/rotation-format";
import { useDayPlans } from "@/components/supply/admin/rotation/use-day-plans";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";
import { isSubmitEnter } from "@/lib/keys";

import { DEALS_API, useDealItemSearch, useDealsWrite } from "./use-daily-deals";

const MAX = DAILY_SALE_LIMITS.planItems;

/** Save the pins and skips of a day; two empty lists clear it. */
export function useSavePlan() {
	return useDealsWrite(
		({ day, ...input }: DailySalePlanInput & { day: string }) =>
			api.put<DailySalesAdmin>(`${DEALS_API}/plans/${day}`, input),
		({ day, pins, skips }) =>
			pins.length + skips.length === 0
				? `Plan of ${dateLabel(day)} cleared`
				: `Plan of ${dateLabel(day)} saved`
	);
}

/** The items pinned or skipped so far, each with a remove button. */
function Chosen({
	title,
	items,
	empty,
	onRemove,
}: {
	title: string;
	items: DailySaleItemRef[];
	empty: string;
	onRemove: (id: string) => void;
}) {
	return (
		<div className="space-y-1.5">
			<p className="font-medium text-sm">
				{title}{" "}
				<span className="font-normal text-muted-foreground tabular-nums">
					{items.length} of {MAX}
				</span>
			</p>
			{items.length === 0 ? (
				<p className="text-muted-foreground text-xs">{empty}</p>
			) : (
				<ul className="flex flex-wrap gap-1.5">
					{items.map((item) => (
						<li
							className="inline-flex max-w-full items-center gap-1 rounded-full bg-tint py-0.5 pr-0.5 pl-3 text-sm"
							key={item.id}
						>
							<span className="truncate">{itemName(item)}</span>
							<Button
								aria-label={`Remove ${itemName(item)}`}
								className="rounded-full"
								onClick={() => onRemove(item.id)}
								size="icon-xs"
								type="button"
								variant="ghost"
							>
								<XIcon />
							</Button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

/** Find an item to pin or skip; a result says why it cannot be pinned. */
function PlanSearch({
	chosen,
	pinsFull,
	skipsFull,
	onPin,
	onSkip,
}: {
	/** Items already pinned or skipped that day. */
	chosen: ReadonlySet<string>;
	pinsFull: boolean;
	skipsFull: boolean;
	onPin: (item: DailySaleItemRef) => void;
	onSkip: (item: DailySaleItemRef) => void;
}) {
	const searchId = useId();
	const [query, setQuery] = useState("");
	const q = useDebouncedValue(query.trim(), 300);
	const search = useDealItemSearch(q);
	const items = (search.data?.items ?? []).filter((i) => !chosen.has(i.id));
	return (
		<div className="space-y-2">
			<div className="space-y-1">
				<Label htmlFor={searchId}>Find an item</Label>
				<Input
					aria-describedby={`${searchId}-hint`}
					autoComplete="off"
					id={searchId}
					onChange={(e) => setQuery(e.target.value)}
					onKeyDown={(e) => {
						// Enter in the search must not save the day.
						if (isSubmitEnter(e)) {
							e.preventDefault();
						}
					}}
					value={query}
				/>
				<p className="text-muted-foreground text-xs" id={`${searchId}-hint`}>
					Type at least 3 letters of the name.
				</p>
			</div>
			{q.length >= 3 ? (
				<ul className="space-y-1">
					{search.isPending ? (
						<li className="p-2 text-muted-foreground text-xs">Searching</li>
					) : null}
					{search.error ? (
						<li className="p-2 text-destructive text-xs">
							The search failed. Type again to retry.
						</li>
					) : null}
					{search.data && items.length === 0 ? (
						<li className="p-2 text-muted-foreground text-xs">
							No item matches.
						</li>
					) : null}
					{items.map((item) => (
						<li
							className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-tint p-2"
							key={item.id}
						>
							<ItemLine item={item}>
								{item.blocked === null ? null : (
									<p className="text-warning text-xs">{item.blocked}</p>
								)}
							</ItemLine>
							<div className="ml-auto flex gap-1.5">
								{item.blocked === null ? (
									<>
										<Button
											aria-label={`Pin ${itemName(item)}`}
											disabled={pinsFull}
											onClick={() => onPin(item)}
											size="sm"
											type="button"
										>
											Pin
										</Button>
										<Button
											aria-label={`Skip ${itemName(item)}`}
											disabled={skipsFull}
											onClick={() => onSkip(item)}
											size="sm"
											type="button"
											variant="outline"
										>
											Skip
										</Button>
									</>
								) : null}
							</div>
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}

/**
 * Pins and skips of one day. Saving both lists empty clears the day. Each day
 * keeps its unsaved picks while another day is shown.
 */
export function PlanDialog({
	view,
	days,
	initialDay,
	onClose,
}: {
	view: DailySalesAdmin;
	/** Days that can be planned. */
	days: string[];
	initialDay: string;
	onClose: () => void;
}) {
	const dayId = useId();
	const today = view.today.day;
	const {
		change,
		day,
		pins,
		refused,
		saved,
		seen,
		setDay,
		skips,
		unsaved,
		waiting,
	} = useDayPlans(view.plans, initialDay, onClose);
	const planned = new Set(view.plans.map((plan) => plan.day));
	const empty = pins.length + skips.length === 0;
	const save = useSavePlan();
	const dayNote = (d: string) => {
		if (unsaved.includes(d)) {
			return " (not saved)";
		}
		return planned.has(d) ? " (planned)" : "";
	};
	const without = (list: DailySaleItemRef[], id: string) =>
		list.filter((item) => item.id !== id);
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			open
		>
			<DialogContent className="sm:max-w-lg">
				<form
					className="space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						save.mutate(
							{ ...planIds({ pins, skips }), day, seen },
							{ onError: refused, onSuccess: saved }
						);
					}}
				>
					<DialogHeader>
						<DialogTitle>Plan a day of deals</DialogTitle>
						<DialogDescription>
							Pinned items are on sale that day if they still can be; skipped
							items are not. Up to {MAX} of each.
						</DialogDescription>
					</DialogHeader>
					<fieldset className="min-w-0 space-y-4" disabled={save.isPending}>
						<div className="space-y-1">
							<Label htmlFor={dayId}>Day (UTC)</Label>
							<OptionSelect
								aria-describedby={day === today ? `${dayId}-hint` : undefined}
								id={dayId}
								onValueChange={setDay}
								options={days.map((d) => ({
									label: `${longDayLabel(d, today)}${dayNote(d)}`,
									value: d,
								}))}
								value={day}
							/>
							{day === today ? (
								<p
									className="text-muted-foreground text-xs"
									id={`${dayId}-hint`}
								>
									Today's deals change only when you pick a new set for today.
								</p>
							) : null}
						</div>
						<Chosen
							empty="Nothing pinned: the deals are picked at random."
							items={pins}
							onRemove={(id) => change({ pins: without(pins, id) })}
							title="Pinned"
						/>
						<Chosen
							empty="Nothing skipped."
							items={skips}
							onRemove={(id) => change({ skips: without(skips, id) })}
							title="Skipped"
						/>
						<PlanSearch
							chosen={new Set([...pins, ...skips].map((item) => item.id))}
							onPin={(item) => change({ pins: [...pins, item] })}
							onSkip={(item) => change({ skips: [...skips, item] })}
							pinsFull={pins.length >= MAX}
							skipsFull={skips.length >= MAX}
						/>
					</fieldset>
					{waiting.length > 0 ? (
						<p className="text-muted-foreground text-sm" role="status">
							Not saved yet: {waiting.map(dateLabel).join("; ")}. Each day is
							saved on its own.
						</p>
					) : null}
					<DialogFooter>
						<Button onClick={onClose} type="button" variant="outline">
							Cancel
						</Button>
						<Button
							busy={save.isPending}
							disabled={empty && !planned.has(day)}
							type="submit"
						>
							{empty ? "Clear the day" : "Save the day"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
