"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { TRADE_MAX_ITEMS_PER_SIDE } from "@hype/contracts/market-limits";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon, XIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { ItemImage, ItemTooltip } from "@/components/market/item-tile";
import type { InventoryEntry, Items } from "@/components/market/types";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

/**
 * Items to send, picked from the sender's own inventory. Shows what is
 * picked; the grid to pick from opens on demand so the dialog stays short.
 */
export function SendItems({
	selected,
	onChange,
}: {
	selected: string[];
	onChange: (ids: string[]) => void;
}) {
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const inventory = useQuery({
		enabled: open || selected.length > 0,
		queryFn: () => api.get<Items<InventoryEntry>>("/api/market/inventory"),
		queryKey: [...MARKET_KEY, "inventory"],
	});
	const byId = useMemo(
		() =>
			new Map((inventory.data?.items ?? []).map((e) => [e.inventoryItemId, e])),
		[inventory.data]
	);
	const available = useMemo(() => {
		const q = search.trim().toUpperCase();
		return (inventory.data?.items ?? []).filter(
			(e) =>
				!selected.includes(e.inventoryItemId) &&
				`${e.item.quality} ${plainText(e.item.name)}`.toUpperCase().includes(q)
		);
	}, [inventory.data, search, selected]);
	const full = selected.length >= TRADE_MAX_ITEMS_PER_SIDE;

	return (
		<div className="space-y-2">
			<div className="flex items-center justify-between gap-2">
				<p className="text-sm font-medium">
					Items{" "}
					<span className="text-muted-foreground font-normal">
						{selected.length > 0
							? countLabel(selected.length, "item")
							: "none picked"}
					</span>
				</p>
				<Button
					aria-expanded={open}
					onClick={() => setOpen(!open)}
					size="sm"
					type="button"
					variant="secondary"
				>
					{open ? null : <PlusIcon />}
					{open ? "Done picking" : "Add items"}
				</Button>
			</div>
			{selected.length > 0 ? (
				<ul className="flex flex-wrap gap-1.5">
					{selected.map((id) => {
						const entry = byId.get(id);
						return (
							<li key={id}>
								<ItemTooltip
									item={entry?.item ?? null}
									trigger={
										<button
											aria-label={`Remove ${plainText(entry?.item.name ?? "item")}`}
											className="group focus-visible:ring-ring relative rounded-md outline-none focus-visible:ring-2"
											onClick={() => onChange(selected.filter((x) => x !== id))}
											type="button"
										/>
									}
								>
									<ItemImage className="size-11" item={entry?.item ?? null} />
									<XIcon
										aria-hidden="true"
										className="bg-background absolute top-0 right-0 size-3.5 rounded-full"
									/>
								</ItemTooltip>
							</li>
						);
					})}
				</ul>
			) : null}
			{open ? (
				<div className="bg-tint space-y-2 rounded-lg p-2">
					<Input
						aria-label="Search your inventory"
						onChange={(e) => setSearch(e.target.value)}
						placeholder="Search your inventory"
						value={search}
					/>
					{inventory.isPending ? (
						<Skeleton className="h-24 w-full rounded-md" />
					) : null}
					{inventory.error && !inventory.data ? (
						<QueryError
							error={inventory.error}
							onRetry={() => inventory.refetch()}
							title="Couldn't load your inventory"
						/>
					) : null}
					{inventory.data && available.length === 0 ? (
						<p className="text-muted-foreground p-3 text-center text-sm">
							{inventory.data.items.length === 0
								? "Your inventory is empty."
								: "No items match."}
						</p>
					) : null}
					{full ? (
						<p className="text-muted-foreground text-xs">
							An offer holds at most {TRADE_MAX_ITEMS_PER_SIDE} items.
						</p>
					) : null}
					<div className="grid max-h-48 grid-cols-6 gap-1.5 overflow-y-auto sm:grid-cols-8">
						{available.slice(0, 240).map((e) => (
							<ItemTooltip
								item={e.item}
								key={e.inventoryItemId}
								trigger={
									<button
										aria-label={`Add ${e.item.quality} ${plainText(e.item.name)}`}
										className="focus-visible:ring-ring rounded-md outline-none focus-visible:ring-2 disabled:opacity-50"
										disabled={full}
										onClick={() => onChange([...selected, e.inventoryItemId])}
										type="button"
									/>
								}
							>
								<ItemImage item={e.item} />
							</ItemTooltip>
						))}
					</div>
				</div>
			) : null}
		</div>
	);
}
