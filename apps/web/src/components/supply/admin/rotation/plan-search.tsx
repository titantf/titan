"use client";

import type {
	SupplyDropItemRef,
	SupplyDropSettings,
} from "@hype/contracts/supply-drop";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useId, useState } from "react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { isSubmitEnter } from "@/lib/keys";
import { ItemThumb, itemName } from "./item-thumb";
import { pinBlock } from "./rotation-format";
import { useDropItemSearch } from "./use-rotation";

/**
 * Find an item to pin or skip on a day. A result says why it cannot be
 * pinned (skips take any item).
 */
export function PlanSearch({
	settings,
	chosen,
	pinsFull,
	skipsFull,
	onPin,
	onSkip,
}: {
	settings: SupplyDropSettings;
	/** Items already pinned or skipped that day. */
	chosen: ReadonlySet<string>;
	pinsFull: boolean;
	skipsFull: boolean;
	onPin: (item: SupplyDropItemRef) => void;
	onSkip: (item: SupplyDropItemRef) => void;
}) {
	const searchId = useId();
	const [query, setQuery] = useState("");
	const q = useDebouncedValue(query.trim(), 300);
	const search = useDropItemSearch(q);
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
					Type at least 2 letters of the name.
				</p>
			</div>
			{q.length >= 2 ? (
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
					{items.map((item) => {
						const block = pinBlock(item, settings);
						const name = itemName(item);
						return (
							<li
								className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-tint p-2"
								key={item.id}
							>
								<ItemThumb item={item}>
									<p
										className={
											block
												? "text-warning text-xs"
												: "text-muted-foreground text-xs"
										}
									>
										{block ?? "Pins to the drop"}
									</p>
								</ItemThumb>
								<div className="ml-auto flex gap-1.5">
									{block === null ? (
										<Button
											aria-label={`Pin ${name}`}
											disabled={pinsFull}
											onClick={() => onPin(item)}
											size="sm"
											type="button"
										>
											Pin
										</Button>
									) : null}
									<Button
										aria-label={`Skip ${name}`}
										disabled={skipsFull}
										onClick={() => onSkip(item)}
										size="sm"
										type="button"
										variant="outline"
									>
										Skip
									</Button>
								</div>
							</li>
						);
					})}
				</ul>
			) : null}
		</div>
	);
}
