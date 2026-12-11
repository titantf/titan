"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { ScrollArea } from "@hype/ui/components/scroll-area";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import type { ReactNode } from "react";
import { useMemo, useRef, useState } from "react";
import { QueryError } from "@/components/site/query-state";
import { toast } from "@/lib/toast";

import { ItemImage, ItemTooltip } from "../item-tile";
import type { InventoryEntry, MarketUser } from "../types";
import type { Side } from "./offer-draft";
import { autoAddError, availableEntries } from "./offer-draft";

/** The inventory query of the open tab. */
interface InventorySource {
	data?: { items: InventoryEntry[] };
	error: Error | null;
	isPending: boolean;
	refetch: () => unknown;
}

const GRID = "grid grid-cols-5 gap-2 p-2 sm:grid-cols-8 lg:grid-cols-10";

/**
 * Both inventories as tabs: search, "Auto add" of the first N matches, the
 * side's currency inputs (`children`) and the grid of items to add.
 */
export function OfferInventoryPicker({
	children,
	onAdd,
	onTab,
	partner,
	selected,
	source,
	tab,
}: {
	children: ReactNode;
	onAdd: (ids: string[]) => void;
	onTab: (tab: Side) => void;
	partner: MarketUser;
	/** Items the open tab's side already offers. */
	selected: string[];
	source: InventorySource;
	tab: Side;
}) {
	const [search, setSearch] = useState("");
	const [autoCount, setAutoCount] = useState("");
	const available = useMemo(
		() => availableEntries(source.data?.items ?? [], selected, search),
		[source.data, search, selected]
	);

	const autoAdd = () => {
		const error = autoAddError(autoCount, available.length);
		if (error) {
			toast.error(error);
			return;
		}
		const n = Number(autoCount);
		toast.success(`Adding ${n} items…`);
		onAdd(available.slice(0, n).map((e) => e.inventoryItemId));
		setAutoCount("");
	};

	const gridRef = useRef<HTMLDivElement>(null);
	// The added tile leaves the grid: keep focus on the grid (next tile), or
	// on the side's offered panel once the grid is empty.
	const addAt = (id: string, index: number) => {
		onAdd([id]);
		requestAnimationFrame(() => {
			const tiles = gridRef.current?.querySelectorAll<HTMLElement>("button");
			const next = tiles?.[index] ?? tiles?.[index - 1];
			const panels =
				document.querySelectorAll<HTMLElement>("[data-offer-panel]");
			(next ?? panels[tab === "mine" ? 0 : 1])?.focus();
		});
	};

	return (
		<section className="rounded-lg border">
			<div className="flex flex-wrap items-center justify-between gap-2 border-b p-2">
				<Tabs onValueChange={(v) => onTab(v as Side)} value={tab}>
					<TabsList>
						<TabsTrigger value="mine">Your inventory</TabsTrigger>
						<TabsTrigger value="theirs">{partner.name}'s inventory</TabsTrigger>
					</TabsList>
				</Tabs>
				<div className="flex flex-wrap items-center gap-2">
					<Input
						aria-label={
							tab === "mine"
								? "Search your inventory"
								: `Search ${partner.name}'s inventory`
						}
						className="h-7 w-44"
						onChange={(e) => setSearch(e.target.value)}
						placeholder="Search…"
						value={search}
					/>
					<Input
						aria-label="Auto add count"
						className="h-7 w-20"
						inputMode="numeric"
						onChange={(e) => setAutoCount(e.target.value)}
						placeholder="N"
						value={autoCount}
					/>
					<Button onClick={autoAdd} size="sm" variant="outline">
						Auto add
					</Button>
				</div>
			</div>
			{children}
			<ScrollArea className="h-80">
				{source.isPending ? (
					<div className={GRID}>
						{Array.from({ length: 20 }, (_, i) => (
							<Skeleton className="aspect-square" key={String(i)} />
						))}
					</div>
				) : null}
				{source.error ? (
					<div className="p-2">
						<QueryError
							error={source.error}
							onRetry={() => source.refetch()}
							title="Couldn't load this inventory"
						/>
					</div>
				) : null}
				{source.data && available.length === 0 ? (
					<p className="p-8 text-center text-muted-foreground text-sm">
						No items found.
					</p>
				) : null}
				<div className={GRID} ref={gridRef}>
					{available.map((e, i) => (
						<ItemTooltip
							item={e.item}
							key={e.inventoryItemId}
							trigger={
								<button
									aria-label={`Add ${e.item.quality} ${plainText(e.item.name)}`}
									className="rounded-md p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
									onClick={() => addAt(e.inventoryItemId, i)}
									type="button"
								/>
							}
						>
							<ItemImage item={e.item} />
						</ItemTooltip>
					))}
				</div>
			</ScrollArea>
		</section>
	);
}
