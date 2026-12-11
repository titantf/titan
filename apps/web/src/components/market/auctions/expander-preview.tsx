import { ArrowRightIcon } from "lucide-react";

import { ItemImage } from "@/components/market/item-tile";
import type { InventoryEntry } from "@/components/market/types";

import { SHELF_RULES, shelfCount } from "./shelves";
import { StallRack } from "./stall-rack";
import type { StallEntry } from "./types";

/**
 * The picture in "Use a Shelf Expander?": the expander that gets used up,
 * the shelf count before and after in the display face, the stall as it will
 * look with the new shelves dropping in, and how far the stall is from the
 * most a stall can have. Decorative except the counts, which the dialog's
 * text also gives.
 */
export function ExpanderPreview({
	expander,
	add,
	total,
	used,
	entries,
}: {
	expander: InventoryEntry;
	add: number;
	total: number;
	used: number;
	entries?: StallEntry[];
}) {
	const after = total + add;
	const share = Math.min(1, after / SHELF_RULES.cap);
	return (
		<div className="bg-tint space-y-4 rounded-xl p-4">
			{/* The dialog's text already says "from 5 to 7 shelves". */}
			<div aria-hidden="true" className="flex items-center gap-3">
				<ItemImage className="size-14 shrink-0" item={expander.item} />
				<ArrowRightIcon
					aria-hidden="true"
					className="text-muted-foreground size-4 shrink-0"
				/>
				<p className="font-display flex items-baseline gap-2 text-3xl leading-none font-extrabold uppercase tabular-nums">
					<span className="text-muted-foreground">{total}</span>
					<ArrowRightIcon aria-hidden="true" className="size-5 self-center" />
					<span className="text-brand">{after}</span>
					<span className="text-muted-foreground font-sans text-sm font-semibold normal-case">
						shelves
					</span>
				</p>
			</div>
			<StallRack added={add} entries={entries} total={total} used={used} />
			<div className="space-y-1.5">
				<div className="bg-foreground/10 h-1.5 overflow-hidden rounded-full">
					<div
						className="bg-brand h-full rounded-full"
						style={{ width: `${share * 100}%` }}
					/>
				</div>
				<p className="text-muted-foreground text-xs tabular-nums">
					{shelfCount(after)} of {SHELF_RULES.cap}, the most a stall can have.
				</p>
			</div>
		</div>
	);
}
