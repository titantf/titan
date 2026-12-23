"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, SparklesIcon } from "lucide-react";
import { itemFrame } from "@/components/items/item-image";
import { CardArt } from "@/components/site/card-art";
import { useMe } from "@/hooks/use-me";
import { ITEM_TILES } from "./item-tiles";

import type { SitePerkItem, SiteShopGroup } from "./site-shop";

/**
 * The Site Look category's kinds as a row of chips, "All" first: it scrolls
 * sideways on a phone and wraps from a tablet up.
 */
export function SiteKindChips({
	group,
	groups,
	onGroup,
}: {
	/** The kind chosen; null for all. */
	group: string | null;
	groups: readonly SiteShopGroup[];
	onGroup: (group: string | null) => void;
}) {
	const chips = [{ id: null, label: "All" }, ...groups];
	return (
		<fieldset
			aria-label="Kind of item"
			className="max-sm:page-bleed flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible"
		>
			{chips.map((chip) => {
				const on = group === chip.id;
				return (
					<Button
						aria-pressed={on}
						className={cn("shrink-0", !on && "text-muted-foreground")}
						key={chip.id ?? "all"}
						onClick={() => onGroup(chip.id)}
						size="xs"
						variant={on ? "default" : "outline"}
					>
						{chip.label}
					</Button>
				);
			})}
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
 * The Titan+ perks of the Loadout's Site part as shop tiles: in the Site Look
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
