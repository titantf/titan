"use client";

import { CheckIcon, LockIcon } from "lucide-react";
import { ItemTile } from "@/components/inventory/item-tile";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { fromBasic } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { fillOrder } from "./fill";
import { stackCopies } from "./group";
import { inputPhrase, LOCK_TEXT } from "./labels";
import { Panel } from "./panel";
import { lockOf, matches, type Picks, type Slot } from "./rules";
import type { OwnedItem } from "./types";

const CHIP =
	"absolute bottom-0.5 left-0.5 rounded bg-background/90 px-1 font-medium text-[9px] leading-4";

/**
 * The player's items that fit the active slot, in the order "Fill for me"
 * takes them. Clicking a tile puts one copy in the slot. Items that fit but
 * are locked are listed underneath with the reason and what frees them.
 */
export function ItemPicker({
	slot,
	inventory,
	picks,
	onPick,
}: {
	/** The slot being filled, or null when every slot holds an item. */
	slot: Slot | null;
	inventory: OwnedItem[];
	picks: Picks;
	onPick: (item: OwnedItem) => void;
}) {
	if (!slot) {
		return (
			<Panel id="bp-picker" title="Your items">
				<p className="px-4 py-6 text-muted-foreground text-sm">
					Every slot holds an item. Click a slot on the sheet to take its item
					out and pick another.
				</p>
			</Panel>
		);
	}
	const { input } = slot;
	const pickedIds = new Set(Object.values(picks).map((item) => item.id));
	// A "same item" row that already holds an item only takes more copies of it.
	const started = input.same
		? Object.entries(picks).find(
				([key, item]) => key.startsWith(`${input.id}:`) && item
			)?.[1].itemId
		: undefined;
	const fits = fillOrder(inventory).filter(
		(item) => matches(input, item) && (!started || item.itemId === started)
	);
	const stacks = stackCopies(fits, pickedIds);
	const locked = inventory.filter(
		(item) => lockOf(item) && matches(input, item)
	);
	const bound = fits.some((item) => !item.tradable);

	return (
		<Panel
			aside={`for slot ${slot.number}: ${inputPhrase(input, 1)}`}
			id="bp-picker"
			title="Your items"
		>
			{stacks.length > 0 ? (
				<ul className="flex flex-wrap gap-2 px-4 pt-4 pb-3">
					{stacks.map((stack) => {
						const next = stack.items.find((item) => !pickedIds.has(item.id));
						const sample = stack.items[0] as OwnedItem;
						const left = stack.items.length - stack.inUse;
						return (
							<li key={stack.key}>
								<ItemTile
									badge={
										<>
											{sample.tradable ? null : (
												<span className={CHIP}>No trade</span>
											)}
											{stack.inUse > 0 ? (
												<span className="absolute top-0.5 left-0.5 flex items-center gap-0.5 rounded bg-foreground px-1 font-medium text-[10px] text-background leading-4">
													<CheckIcon aria-hidden="true" className="size-2.5" />
													{stack.inUse} in
												</span>
											) : null}
										</>
									}
									count={left}
									disabled={!next}
									item={sample}
									onClick={next ? () => onPick(next) : undefined}
									size="sm"
								/>
							</li>
						);
					})}
				</ul>
			) : (
				<p className="px-4 py-6 text-muted-foreground text-sm">
					{started
						? "You have no more copies of that item. This row takes copies of one item only."
						: `No item of yours fits this slot. It takes ${inputPhrase(input, 1)}.`}
				</p>
			)}
			{stacks.length > 0 ? (
				<p className="px-4 pb-4 text-muted-foreground text-xs">
					Sorted the way Fill for me picks: spare copies and the lowest quality
					first.
					{bound ? " An item marked No trade makes the result untradable." : ""}
				</p>
			) : null}
			{locked.length > 0 ? (
				<div className="bg-tint">
					<h3 className="flex items-center gap-1.5 px-4 pt-3 font-medium text-muted-foreground text-xs">
						<LockIcon aria-hidden="true" className="size-3" />
						{locked.length} that fit cannot be used
					</h3>
					<ul className="space-y-2.5 px-4 pt-2.5 pb-4">
						{locked.map((item) => {
							const lock = lockOf(item) ?? "uncraftable";
							return (
								<li className="flex items-center gap-3" key={item.id}>
									<span
										className="item-frame flex size-9 shrink-0 items-center justify-center p-1 opacity-60"
										{...itemFrame(item.quality)}
									>
										<ItemImg
											alt=""
											image={item.image}
											preview={fromBasic(item)}
											size={36}
										/>
									</span>
									<span className="min-w-0 text-xs">
										<span className="block truncate font-medium text-sm">
											{item.quality} <ColouredText text={item.name} />
										</span>
										<span className="text-muted-foreground">
											{LOCK_TEXT[lock].why}. {LOCK_TEXT[lock].fix}
										</span>
									</span>
								</li>
							);
						})}
					</ul>
				</div>
			) : null}
		</Panel>
	);
}
