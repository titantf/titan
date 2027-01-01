"use client";

import { shownName } from "@hype/contracts/colour-codes";
import { TRADE_POST_CATALOG_SHOWN } from "@hype/contracts/trade-post-limits";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { QueryError } from "@/components/site/query-state";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";

import type { MarketItem } from "../types";
import { POSTS_KEY, type TradePostCatalog } from "./types";

const MIN_LETTERS = 2;

/**
 * Search the item catalogue by name and pick one item: the board's "Has"
 * and "Wants" filters, a quick type-ahead in a popover. Forms that pick
 * items (a post's Wants) use the shared item picker (#937) instead. Results
 * are real buttons under the field; picking one clears the search.
 */
export function ItemSearch({
	label,
	hideLabel = false,
	placeholder = "Search items by name",
	exclude,
	disabled = false,
	hint,
	onPick,
	id: givenId,
}: {
	label: string;
	hideLabel?: boolean;
	placeholder?: string;
	/** Catalogue ids that cannot be picked again. */
	exclude?: ReadonlySet<string>;
	disabled?: boolean;
	hint?: string;
	onPick: (item: MarketItem) => void;
	id?: string;
}) {
	const ownId = useId();
	const id = givenId ?? ownId;
	const [text, setText] = useState("");
	const search = useDebouncedValue(text.trim(), 250);
	const active = search.length >= MIN_LETTERS && !disabled;
	const query = useQuery({
		enabled: active,
		queryFn: () =>
			api.get<TradePostCatalog>("/api/market/posts/catalog", { search }),
		queryKey: [...POSTS_KEY, "catalog", search],
		staleTime: 60_000,
	});
	const results = (query.data?.items ?? []).filter(
		(item) => !exclude?.has(item.id)
	);
	return (
		<div className="space-y-1.5">
			<Label className={hideLabel ? "sr-only" : undefined} htmlFor={id}>
				{label}
			</Label>
			<Input
				aria-describedby={hint ? `${id}-hint` : undefined}
				autoComplete="off"
				disabled={disabled}
				id={id}
				onChange={(e) => setText(e.target.value)}
				onKeyDown={(e) => {
					// Enter in the search box must not submit the form around it.
					if (e.key === "Enter") {
						e.preventDefault();
					}
				}}
				placeholder={placeholder}
				value={text}
			/>
			{hint ? (
				<p className="text-muted-foreground text-xs" id={`${id}-hint`}>
					{hint}
				</p>
			) : null}
			{active && query.error ? (
				<QueryError
					error={query.error}
					onRetry={() => query.refetch()}
					title="Couldn't search the catalogue"
				/>
			) : null}
			{active && !query.error ? (
				<ul
					aria-label={`${label}: results`}
					className="max-h-56 space-y-0.5 overflow-y-auto rounded-lg bg-tint p-1"
				>
					{query.isPending ? (
						<li className="px-2 py-1.5 text-muted-foreground text-sm">
							Searching…
						</li>
					) : null}
					{query.data && results.length === 0 ? (
						<li className="px-2 py-1.5 text-muted-foreground text-sm">
							No item with that name. Try fewer letters.
						</li>
					) : null}
					{results.map((item) => (
						<li key={item.id}>
							<button
								className="flex w-full items-center gap-2 rounded-md p-1 text-left text-sm outline-none hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
								onClick={() => {
									onPick(item);
									setText("");
								}}
								type="button"
							>
								<ItemTile
									beside="name and quality"
									item={item}
									preview={false}
									size={32}
									tooltip={false}
								/>
								<span className="min-w-0 flex-1 truncate">
									<ColouredText text={shownName(item)} />
									<span className="text-muted-foreground"> {item.quality}</span>
								</span>
							</button>
						</li>
					))}
					{(query.data?.items.length ?? 0) >= TRADE_POST_CATALOG_SHOWN ? (
						<li className="px-2 py-1.5 text-muted-foreground text-xs">
							These are the closest names. Type more of the name to see others.
						</li>
					) : null}
				</ul>
			) : null}
		</div>
	);
}
