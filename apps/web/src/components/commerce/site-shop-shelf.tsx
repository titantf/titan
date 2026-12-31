"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, SparklesIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { withCurrency } from "@/components/core/currency-amount";
import { itemFrame } from "@/components/items/item-image";
import { CardArt } from "@/components/site/card-art";
import { FilterChip } from "@/components/site/filter-chip";
import { useMe } from "@/hooks/use-me";
import { ITEM_TILES } from "./item-tiles";

import type { SitePerkItem, SiteShopGroup } from "./site-shop";

/**
 * The Site Look category's kinds as a row of chips, "All" first: it scrolls
 * sideways on a phone (unless it may `wrap`) and wraps from a tablet up.
 */
export function SiteKindChips({
	group,
	groups,
	label = "Kind of item",
	onGroup,
	wrap = false,
}: {
	/** The kind chosen; null for all. */
	group: string | null;
	groups: readonly SiteShopGroup[];
	/** What the row chooses, for screen readers. */
	label?: string;
	onGroup: (group: string | null) => void;
	/** On several rows on a phone too: in a drawer there is room below. */
	wrap?: boolean;
}) {
	const chips = [{ id: null, label: "All" }, ...groups];
	const row = useRef<HTMLFieldSetElement>(null);
	// On a phone the chosen kind can sit past the edge: slide the row to it.
	useEffect(() => {
		const chip = row.current?.querySelector<HTMLElement>(
			`[data-kind="${group ?? "all"}"]`
		);
		if (row.current && chip) {
			const room = row.current.clientWidth - chip.offsetWidth;
			row.current.scrollTo({ left: chip.offsetLeft - room / 2 });
		}
	}, [group]);
	return (
		<fieldset
			aria-label={label}
			className={cn(
				// A fieldset is as wide as its longest row unless told otherwise.
				"relative flex min-w-0 gap-1.5",
				// On a phone the row's own room above and below is what a finger may
				// hit: the chips' area grows into it, and the row does not scroll down.
				wrap
					? "flex-wrap"
					: "max-sm:page-bleed overflow-x-auto [scrollbar-width:none] max-sm:-mt-[12px] max-sm:mb-1 max-sm:py-[12px] max-sm:[--tap-y:-13px] sm:flex-wrap sm:overflow-visible sm:pb-1"
			)}
			ref={row}
		>
			{chips.map((chip) => (
				<FilterChip
					data-kind={chip.id ?? "all"}
					key={chip.id ?? "all"}
					onClick={() => onGroup(chip.id)}
					pressed={group === chip.id}
					size="sm"
				>
					{withCurrency(chip.label)}
				</FilterChip>
			))}
		</fieldset>
	);
}

function PerkCard({
	item,
	owned,
	onOpen,
}: {
	item: SitePerkItem;
	owned: boolean;
	onOpen: () => void;
}) {
	return (
		<div
			className="item-frame group relative flex flex-col gap-2 rounded-lg bg-card p-2"
			{...itemFrame(null)}
		>
			<button
				aria-label={`${item.name}, ${item.kindLabel}`}
				className="flex flex-col gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
				onClick={onOpen}
				type="button"
			>
				<span className="grid aspect-square place-items-center overflow-hidden rounded-md bg-tint p-3">
					<CardArt
						className="size-3/4 bg-transparent sm:size-3/4"
						src={item.perk.art}
					/>
				</span>
				<span className="block min-w-0 space-y-0.5 px-0.5">
					<span className="block truncate font-medium text-sm">
						{item.name}
					</span>
					<span className="block truncate text-muted-foreground text-xs">
						{item.kindLabel}
					</span>
				</span>
			</button>
			<Button
				className="mt-auto w-full"
				onClick={onOpen}
				size="sm"
				variant={owned ? "outline" : "secondary"}
			>
				{owned ? (
					<CheckIcon aria-hidden="true" />
				) : (
					<SparklesIcon aria-hidden="true" />
				)}
				{owned ? "Owned" : "With Titan+"}
			</Button>
		</div>
	);
}

/**
 * The Titan+ perks of the Loadout's Website part as shop tiles: in the Site Look
 * category, or the matches of a search above the catalogue's own results.
 */
export function SiteShopShelf({
	items,
	onOpen,
}: {
	items: readonly SitePerkItem[];
	onOpen: (ref: string) => void;
}) {
	const { data: me } = useMe();
	return (
		<section aria-label="Comes with Titan+" className="space-y-2">
			<h2 className="font-medium text-muted-foreground text-xs">
				Comes with Titan+
			</h2>
			<div className={ITEM_TILES}>
				{items.map((item) => (
					<PerkCard
						item={item}
						key={item.ref}
						onOpen={() => onOpen(item.ref)}
						owned={Boolean(me?.plus)}
					/>
				))}
			</div>
		</section>
	);
}
