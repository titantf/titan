"use client";

import { ignoresSale } from "@hype/contracts/sale-price";
import { staffItemSalePrice } from "@hype/contracts/staff-item-registry";
import {
	STAFF_ITEM_BULK_MAX,
	type StaffItemBulkAction,
	type StaffItemBulkResult,
	type StaffItemRow,
} from "@hype/contracts/staff-items";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { CurrencyText } from "@/components/core/currency-amount";
import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import { measureBottomBar } from "@/components/site/bottom-bar";
import { useFormErrors } from "@/hooks/use-form-errors";
import { errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { bulkItems } from "./items-api";
import { askedPrice, percentLabel, priceLabel } from "./items-format";

interface ActionCopy {
	button: string;
	confirm: (n: number) => string;
	destructive?: boolean;
	says: string;
	title: string;
}

const COPY: Record<StaffItemBulkAction, ActionCopy> = {
	endSale: {
		button: "End sale",
		confirm: (n) => `End the sale on ${countLabel(n, "item")}`,
		says: "The items go back to their full price in the shop at once.",
		title: "End the sale",
	},
	feature: {
		button: "Feature",
		confirm: (n) => `Feature ${countLabel(n, "item")}`,
		says: "Featured items are shown first in the shop.",
		title: "Feature items",
	},
	retire: {
		button: "Retire",
		confirm: (n) => `Retire ${countLabel(n, "item")}`,
		destructive: true,
		says: "Retired items leave the shop, the chests and every other drop. Copies players own keep working. You can restore an item later.",
		title: "Retire items",
	},
	sale: {
		button: "Put on sale",
		confirm: (n) => `Put ${countLabel(n, "item")} on sale`,
		says: "The shop sells the items at the reduced price at once, or from their first day in the shop.",
		title: "Put items on sale",
	},
	unfeature: {
		button: "Unfeature",
		confirm: (n) => `Unfeature ${countLabel(n, "item")}`,
		says: "The items are no longer shown first in the shop.",
		title: "Stop featuring items",
	},
};

export const BULK_ACTIONS: StaffItemBulkAction[] = [
	"feature",
	"unfeature",
	"sale",
	"endSale",
	"retire",
];

/** A bulk sale on one row that is not retired. */
function salePreview(
	sale: number,
	row: StaffItemRow
): { change: string } | { skip: string } {
	if (row.price <= 0) {
		return {
			skip:
				askedPrice(row).amount > 0
					? "priced in gems, which have no sales"
					: "not in the shop (price 0)",
		};
	}
	if (row.saleWindow === "ended") {
		return { skip: "no longer sold" };
	}
	if (ignoresSale(row.function)) {
		return { skip: "gift cards, Titan+ passes and cheat codes ignore sales" };
	}
	const next = staffItemSalePrice(row.price, sale);
	if (next <= 0) {
		return { skip: "the sale would make it free" };
	}
	return row.sale === sale
		? { skip: "already at this sale" }
		: {
				change: `${priceLabel(row.price, row.function)} to ${priceLabel(next, row.function)}`,
			};
}

/**
 * What the action does to one row, as the server will decide it
 * (services/inventory/staff-items/lifecycle.ts `bulkPlan`); the server's
 * answer lists what was really changed and skipped.
 */
export function bulkPreview(
	action: StaffItemBulkAction,
	sale: number,
	row: StaffItemRow
): { change: string } | { skip: string } {
	const retired = row.state === "retired";
	switch (action) {
		case "feature":
			return row.featured
				? { skip: "already featured" }
				: { change: "becomes featured" };
		case "unfeature":
			return row.featured
				? { change: "no longer featured" }
				: { skip: "not featured" };
		case "endSale":
			return row.sale > 0
				? {
						change: `${priceLabel(row.salePrice, row.function)} to ${priceLabel(row.price, row.function)}`,
					}
				: { skip: "not on sale" };
		case "retire":
			return retired
				? { skip: "already retired" }
				: { change: "leaves the shop and the drops" };
		default:
			return retired ? { skip: "retired" } : salePreview(sale, row);
	}
}

const resultText = (result: StaffItemBulkResult): string => {
	const changed = `Changed ${countLabel(result.changed.length, "item")}.`;
	if (result.skipped.length === 0) {
		return changed;
	}
	const reasons = [...new Set(result.skipped.map((s) => s.why))].join(", ");
	return `${changed} Left ${result.skipped.length} as they were: ${reasons}.`;
};

/** Confirm one bulk action: what changes per item, the reason, then go. */
export function BulkDialog({
	action,
	rows,
	onClose,
	onDone,
}: {
	action: StaffItemBulkAction;
	rows: StaffItemRow[];
	onClose: () => void;
	onDone: () => void;
}) {
	const copy = COPY[action];
	const [reason, setReason] = useState("");
	const [percent, setPercent] = useState("25");
	const form = useFormErrors();
	const sale = Math.round(Number(percent) * 100) / 10_000;
	const validSale = action !== "sale" || (sale > 0 && sale < 1);
	const preview = rows.map((row) => ({
		plan: bulkPreview(action, sale, row),
		row,
	}));
	const changing = preview.filter((p) => "change" in p.plan).length;
	const run = useMutation({
		mutationFn: () =>
			bulkItems({
				action,
				ids: rows.map((row) => row.id),
				reason: reason.trim(),
				sale: action === "sale" ? sale : undefined,
			}),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not change the items")),
		onSuccess: (result) => {
			toast.success(resultText(result));
			onDone();
			onClose();
		},
	});
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent className="sm:max-w-lg">
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => run.mutate(),
						() => ({
							"bulk-reason":
								reason.trim().length >= MIN_REASON_LENGTH
									? null
									: "Give a reason for the audit log.",
							"bulk-sale": validSale
								? null
								: "Enter a discount above 0 and below 100.",
						})
					)}
				>
					<DialogHeader>
						<DialogTitle>{copy.title}</DialogTitle>
						<DialogDescription>
							{copy.says} Each item gets its own entry in the audit log.
						</DialogDescription>
					</DialogHeader>
					{action === "sale" ? (
						<Field>
							<FieldLabel htmlFor="bulk-sale">Discount in percent</FieldLabel>
							<Input
								className="max-w-32 tabular-nums"
								id="bulk-sale"
								inputMode="decimal"
								max={99}
								min={1}
								onChange={(e) => {
									setPercent(e.target.value);
									form.clear("bulk-sale");
								}}
								type="number"
								value={percent}
								{...form.invalid("bulk-sale")}
							/>
							{validSale ? (
								<FieldDescription>
									{percentLabel(sale)} off the price of each item.
								</FieldDescription>
							) : null}
							{form.error("bulk-sale")}
						</Field>
					) : null}
					<div className="rounded-lg bg-tint p-3">
						<p className="font-medium text-sm">
							{changing} of {countLabel(rows.length, "selected item")} will
							change
						</p>
						<ul className="mt-2 max-h-52 space-y-1 overflow-y-auto text-sm">
							{preview.map(({ plan, row }) => (
								<li
									className="flex items-baseline justify-between gap-3"
									key={row.id}
								>
									<span className="min-w-0 truncate">{row.name}</span>
									{"change" in plan ? (
										<span className="shrink-0 tabular-nums">
											<CurrencyText>{plan.change}</CurrencyText>
										</span>
									) : (
										<span className="shrink-0 text-muted-foreground">
											Skipped: {plan.skip}
										</span>
									)}
								</li>
							))}
						</ul>
					</div>
					<Field>
						<FieldLabel htmlFor="bulk-reason">Reason</FieldLabel>
						<Textarea
							id="bulk-reason"
							maxLength={500}
							onChange={(e) => {
								setReason(e.target.value);
								form.clear("bulk-reason");
							}}
							rows={2}
							value={reason}
							{...form.invalid("bulk-reason")}
						/>
						{form.error("bulk-reason")}
					</Field>
					<DialogFooter>
						<Button onClick={onClose} type="button" variant="outline">
							Cancel
						</Button>
						<Button
							busy={run.isPending}
							disabled={changing === 0}
							type="submit"
							variant={copy.destructive ? "destructive" : "default"}
						>
							{copy.confirm(changing)}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/**
 * The bar shown while rows are selected: the count and the five actions.
 * Stuck above the phone tab bar below `md`, solid over the rows, with the
 * corner's buttons above it, as admin/bulk/bulk-bar.tsx.
 */
export function BulkBar({
	count,
	onAction,
	onClear,
}: {
	count: number;
	onAction: (action: StaffItemBulkAction) => void;
	onClear: () => void;
}) {
	const over = count > STAFF_ITEM_BULK_MAX;
	return (
		<div
			aria-label="Actions for the selected items"
			className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-xl bg-popover p-3 shadow-lg md:bottom-3"
			data-bottom-bar=""
			ref={measureBottomBar}
			role="toolbar"
		>
			<span className="mr-auto font-medium text-sm tabular-nums">
				{countLabel(count, "item")} selected
				{over ? (
					<span className="block font-normal text-muted-foreground text-xs">
						One action changes at most {STAFF_ITEM_BULK_MAX} items. Select
						fewer.
					</span>
				) : null}
			</span>
			{BULK_ACTIONS.map((action) => (
				<Button
					disabled={over}
					key={action}
					onClick={() => onAction(action)}
					size="sm"
					variant={action === "retire" ? "destructive" : "secondary"}
				>
					{COPY[action].button}
				</Button>
			))}
			<Button onClick={onClear} size="sm" variant="ghost">
				Clear
			</Button>
		</div>
	);
}
