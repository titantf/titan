"use client";

import type { SupplyItemSearch } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { useId, useState } from "react";

import { ItemImg, itemFrame } from "@/components/items/item-image";
import { fromBasic } from "@/components/items/preview/preview-from";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";

import type { OfferLine } from "./offer-draft";

/**
 * The goods of a new offer: search the store's items (3+ letters), add each
 * once and set how many copies one order delivers. The server only lists what
 * this staff member may sell.
 */
export function ItemPicker({
	lines,
	onChange,
	maxQuantity,
	maxLines,
	errorId,
}: {
	lines: OfferLine[];
	onChange: (lines: OfferLine[]) => void;
	maxQuantity: number;
	maxLines: number;
	/** Id of the search field (the form's error for "no items" points here). */
	errorId: string;
}) {
	const baseId = useId();
	const [query, setQuery] = useState("");
	const q = useDebouncedValue(query.trim(), 300);
	const search = useQuery({
		enabled: q.length >= 3,
		queryFn: () =>
			api.get<SupplyItemSearch>("/api/commerce/admin/supply/items", { q }),
		queryKey: ["commerce", "supply", "admin", "items", q],
		staleTime: 30_000,
	});
	const chosen = new Set(lines.map((l) => l.id));
	const results = (search.data?.items ?? []).filter((i) => !chosen.has(i.id));
	const full = lines.length >= maxLines;
	return (
		<div className="space-y-2">
			<Label htmlFor={errorId}>Items in one order</Label>
			{lines.length > 0 ? (
				<ul className="space-y-1.5">
					{lines.map((line) => {
						const qtyId = `${baseId}-${line.id}`;
						return (
							<li
								className="flex items-center gap-2 rounded-lg bg-tint p-1.5"
								key={line.id}
							>
								<span
									className="item-frame flex size-9 shrink-0 items-center justify-center bg-background"
									{...itemFrame(line.quality)}
								>
									<ItemImg
										alt=""
										className="p-1"
										iconClassName="size-4"
										image={line.image}
										preview={fromBasic(line)}
										quality={line.quality}
										size={36}
									/>
								</span>
								<span className="min-w-0 flex-1 truncate text-sm">
									{line.name}
									<span className="text-muted-foreground"> {line.quality}</span>
								</span>
								<Label className="sr-only" htmlFor={qtyId}>
									Copies of {line.name}
								</Label>
								<Input
									className="w-16 tabular-nums"
									id={qtyId}
									max={maxQuantity}
									min={1}
									onChange={(e) =>
										onChange(
											lines.map((l) =>
												l.id === line.id
													? { ...l, quantity: Number(e.target.value) || 1 }
													: l
											)
										)
									}
									required
									type="number"
									value={line.quantity}
								/>
								<Button
									aria-label={`Remove ${line.name}`}
									onClick={() =>
										onChange(lines.filter((l) => l.id !== line.id))
									}
									size="icon-sm"
									type="button"
									variant="ghost"
								>
									<XIcon />
								</Button>
							</li>
						);
					})}
				</ul>
			) : null}
			<Input
				aria-describedby={`${errorId}-hint`}
				autoComplete="off"
				disabled={full}
				id={errorId}
				onChange={(e) => setQuery(e.target.value)}
				onKeyDown={(e) => {
					// Enter in the search box must not submit the offer form.
					if (e.key === "Enter") {
						e.preventDefault();
					}
				}}
				placeholder="Search items by name"
				value={query}
			/>
			<p className="text-muted-foreground text-xs" id={`${errorId}-hint`}>
				{full
					? `An offer holds at most ${maxLines} different items.`
					: `Type at least 3 letters. Up to ${maxQuantity} copies of one item.`}
			</p>
			{q.length >= 3 && !full ? (
				<ul className="max-h-48 space-y-0.5 overflow-y-auto rounded-lg bg-tint p-1">
					{search.isPending ? (
						<li className="p-2 text-muted-foreground text-xs">Searching</li>
					) : null}
					{search.error ? (
						<li className="p-2 text-destructive text-xs">
							The search failed. Type again to retry.
						</li>
					) : null}
					{search.data && results.length === 0 ? (
						<li className="p-2 text-muted-foreground text-xs">
							No item you may sell matches.
						</li>
					) : null}
					{results.map((item) => (
						<li key={item.id}>
							<button
								className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
								onClick={() => {
									onChange([...lines, { ...item, quantity: 1 }]);
									setQuery("");
								}}
								type="button"
							>
								<span className="min-w-0 flex-1 truncate">{item.name}</span>
								<span className="shrink-0 text-muted-foreground text-xs">
									{item.quality} {item.type}
								</span>
							</button>
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}
