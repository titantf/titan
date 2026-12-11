"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { ConfirmButton } from "@/components/core/confirm-button";
import type { InventoryEntry } from "@/components/market/types";

import { ExpanderPreview } from "./expander-preview";
import type { ShelfUsage } from "./shelves";
import {
	expanderConfirmText,
	expanderShelves,
	expanderTooBigText,
	freeShelves,
	pickExpander,
	SHELF_RULES,
	shelfCount,
	shelfState,
} from "./shelves";
import type { StallEntry } from "./types";

export interface ExpanderActions {
	/** What sits on the shelves now, drawn in the confirm dialog's picture. */
	entries?: StallEntry[];
	/** Where a player without an expander can get one (the shop item). */
	expanderHref: Route;
	/** Unused Shelf Expanders in the viewer's inventory. */
	expanders: InventoryEntry[];
	/** Uses this expander (already confirmed). */
	onUseExpander: (entry: InventoryEntry) => void;
	/** An expander is being used: the button is off and says so. */
	pending?: boolean;
}

/**
 * The way to more shelves: use an owned Shelf Expander after a confirmation
 * that says what changes and that the item is used up, or a link to get one.
 * At the cap it explains why there is no button.
 */
export function AddShelves({
	usage,
	entries,
	expanders,
	expanderHref,
	onUseExpander,
	pending = false,
	size = "sm",
	variant = "outline",
}: ExpanderActions & {
	usage: ShelfUsage;
	size?: "default" | "sm";
	variant?: "default" | "outline";
}) {
	if (usage.total >= SHELF_RULES.cap) {
		return (
			<span className="text-muted-foreground text-xs">
				{SHELF_RULES.cap} shelves is the most a stall can have.
			</span>
		);
	}
	const pick = pickExpander(expanders, usage.total);
	if (!pick) {
		const tooBig = expanderTooBigText(expanders, usage.total);
		return (
			<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<Link className={buttonVariants({ size, variant })} href={expanderHref}>
					<PlusIcon data-icon="inline-start" />
					Get a Shelf Expander
				</Link>
				{tooBig ? (
					<span className="text-muted-foreground max-w-80 text-xs">
						{tooBig}
					</span>
				) : null}
			</span>
		);
	}
	const add = expanderShelves(pick.item.quality);
	return (
		<ConfirmButton
			body={
				<ExpanderPreview
					add={add}
					entries={entries}
					expander={pick}
					total={usage.total}
					used={usage.used}
				/>
			}
			confirmLabel={`Use it, +${shelfCount(add)}`}
			description={expanderConfirmText(
				usage,
				pick.item.quality,
				expanders.length
			)}
			disabled={pending}
			onConfirm={() => onUseExpander(pick)}
			size={size}
			title="Use a Shelf Expander?"
			variant={variant}
		>
			<PlusIcon data-icon="inline-start" />
			{pending ? "Adding shelves…" : `Use Shelf Expander (+${shelfCount(add)})`}
		</ConfirmButton>
	);
}

/** Up to this many shelves are drawn as squares next to the sentence. */
const MAX_PIPS = 12;

/**
 * One line for the sell and auction forms: this listing uses a shelf, and
 * how many are left after it.
 */
export function ShelfLine({ usage }: { usage: ShelfUsage }) {
	const free = freeShelves(usage) - 1;
	return (
		<p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
			{usage.total <= MAX_PIPS ? (
				<span aria-hidden="true" className="flex gap-0.5">
					{Array.from({ length: usage.total }, (_, i) => (
						<span
							className={cn(
								"bg-foreground/12 size-2.5 rounded-[3px]",
								i < usage.used && "bg-foreground/45",
								i === usage.used && "bg-brand"
							)}
							key={String(i)}
						/>
					))}
				</span>
			) : null}
			<span>
				Uses 1 of your {shelfCount(usage.total)}.{" "}
				{free === 0
					? "It is your last free one."
					: `${free} ${free === 1 ? "stays" : "stay"} free.`}
			</span>
		</p>
	);
}

/**
 * Shown instead of the form when no shelf is free: why, and the ways out
 * (use an expander you own or get one, or free a shelf).
 */
export function ShelfFull({
	usage,
	onManage,
	...expander
}: ExpanderActions & {
	usage: ShelfUsage;
	/** "Remove a listing": closes the dialog and shows the stall. */
	onManage: () => void;
}) {
	const over = shelfState(usage) === "over";
	const capped = usage.total >= SHELF_RULES.cap;
	return (
		<div className="bg-warning/12 space-y-3 rounded-xl p-4" role="status">
			<div className="space-y-1">
				<p className="text-sm font-semibold">
					{over
						? `You have ${usage.used} listings on ${shelfCount(usage.total)}`
						: `All ${shelfCount(usage.total)} are in use`}
				</p>
				<p className="text-muted-foreground text-sm">
					Every listing and auction uses one shelf until it sells, ends or you
					remove it.{" "}
					{capped
						? "To sell another item, free a shelf first."
						: "To sell another item, add a shelf or free one."}
				</p>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				<AddShelves {...expander} usage={usage} variant="default" />
				<Button onClick={onManage} size="sm" variant="outline">
					Remove a listing
				</Button>
			</div>
			{pickExpander(expander.expanders, usage.total) ? (
				<p className="text-muted-foreground text-xs">
					You own {expander.expanders.length} Shelf{" "}
					{expander.expanders.length === 1 ? "Expander" : "Expanders"}.
				</p>
			) : null}
		</div>
	);
}
