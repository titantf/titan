"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	LISTING_WANT_MAX_KINDS,
	LISTING_WANT_MAX_QUANTITY,
} from "@hype/contracts/market-exchange-limits";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { MinusIcon, PlusIcon, XIcon } from "lucide-react";
import { useDeferredValue, useState } from "react";

import { BlockError } from "@/components/market/item-market/block-state";
import { ItemImage, ItemTooltip } from "@/components/market/item-tile";
import type { Items, MarketItem } from "@/components/market/types";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { api } from "@/lib/api-client";

/** One thing the seller asks for: a catalogue item and how many. */
export interface WantDraft {
	item: MarketItem;
	quantity: number;
}

/** The request body form of the chosen wants. */
export const wantsBody = (wants: WantDraft[]) =>
	wants.map((w) => ({ itemId: w.item.id, quantity: w.quantity }));

/**
 * "Sell for items": search the catalogue and choose up to four items to ask
 * for, each with a quantity. The chosen wants sit on top as tiles.
 */
export function SellForItems({
	wants,
	onChange,
	exclude,
}: {
	wants: WantDraft[];
	onChange: (wants: WantDraft[]) => void;
	/** The item being sold: it cannot be asked for. */
	exclude?: string;
}) {
	const [search, setSearch] = useState("");
	const term = useDeferredValue(search.trim());
	const catalog = useQuery({
		queryFn: () =>
			api.get<Items<MarketItem>>("/api/market/wantable", { search: term }),
		queryKey: [...MARKET_KEY, "wantable", term],
		staleTime: 60_000,
	});
	const full = wants.length >= LISTING_WANT_MAX_KINDS;
	const setQuantity = (id: string, quantity: number) =>
		onChange(
			wants.map((w) =>
				w.item.id === id
					? {
							...w,
							quantity: Math.min(
								LISTING_WANT_MAX_QUANTITY,
								Math.max(1, quantity)
							),
						}
					: w
			)
		);
	const results = (catalog.data?.items ?? []).filter(
		(item) => item.id !== exclude && !wants.some((w) => w.item.id === item.id)
	);

	return (
		<div className="space-y-3 rounded-xl bg-muted p-3">
			<div>
				<h3 className="font-semibold text-sm">Items you want</h3>
				<p className="text-muted-foreground text-xs">
					Up to {LISTING_WANT_MAX_KINDS} different items, 1 to{" "}
					{LISTING_WANT_MAX_QUANTITY} of each. The first player who has all of
					them gets your item at once.
				</p>
			</div>
			{wants.length > 0 ? (
				<ul aria-label="Wanted items" className="flex flex-wrap gap-2">
					{wants.map((want) => {
						const name = `${want.item.quality} ${plainText(want.item.name)}`;
						return (
							<li
								className="flex items-center gap-2 rounded-xl bg-card py-1.5 pr-1.5 pl-2"
								key={want.item.id}
							>
								<ItemImage className="size-10 shrink-0" item={want.item} />
								<div className="min-w-0">
									<p className="max-w-36 truncate font-medium text-xs">
										{name}
									</p>
									<div className="flex items-center gap-1">
										<Button
											aria-label={`One fewer ${name}`}
											disabled={want.quantity <= 1}
											onClick={() =>
												setQuantity(want.item.id, want.quantity - 1)
											}
											size="icon-xs"
											type="button"
											variant="ghost"
										>
											<MinusIcon />
										</Button>
										<span className="w-5 text-center text-sm tabular-nums">
											{want.quantity}
										</span>
										<Button
											aria-label={`One more ${name}`}
											disabled={want.quantity >= LISTING_WANT_MAX_QUANTITY}
											onClick={() =>
												setQuantity(want.item.id, want.quantity + 1)
											}
											size="icon-xs"
											type="button"
											variant="ghost"
										>
											<PlusIcon />
										</Button>
									</div>
								</div>
								<Button
									aria-label={`Remove ${name}`}
									onClick={() =>
										onChange(wants.filter((w) => w.item.id !== want.item.id))
									}
									size="icon-xs"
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
				aria-label="Search the catalogue for an item you want"
				disabled={full}
				onChange={(e) => setSearch(e.target.value)}
				placeholder={
					full
						? `${LISTING_WANT_MAX_KINDS} items chosen. Remove one to add another.`
						: "Search the catalogue…"
				}
				value={search}
			/>
			{full ? null : (
				<div className="min-h-16">
					{catalog.isPending ? (
						<div className="grid grid-cols-6 gap-2 sm:grid-cols-8">
							{["a", "b", "c", "d", "e", "f"].map((key) => (
								<Skeleton className="aspect-square" key={key} />
							))}
						</div>
					) : null}
					{catalog.error && !catalog.data ? (
						<BlockError
							error={catalog.error}
							onRetry={() => catalog.refetch()}
							what="the catalogue"
						/>
					) : null}
					{catalog.data && results.length === 0 ? (
						<p className="py-3 text-center text-muted-foreground text-xs">
							No item matches. Gift cards and EXP packs cannot be asked for: ask
							for credits on top instead.
						</p>
					) : null}
					<ul className="grid grid-cols-6 gap-2 sm:grid-cols-8">
						{results.map((item) => (
							<li key={item.id}>
								<ItemTooltip
									item={item}
									trigger={
										<button
											aria-label={`Ask for ${item.quality} ${plainText(item.name)}`}
											className="block w-full rounded-md p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
											onClick={() =>
												onChange([...wants, { item, quantity: 1 }])
											}
											type="button"
										/>
									}
								>
									<ItemImage item={item} />
								</ItemTooltip>
							</li>
						))}
					</ul>
				</div>
			)}
		</div>
	);
}
