"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { catalogSourceLabel } from "@hype/contracts/item-catalog";
import type { CatalogRow } from "@hype/contracts/item-catalog-schemas";
import { itemTypeName } from "@hype/contracts/item-type-names";
import type { Route } from "next";
import Link from "next/link";

import { ItemImg, itemFrame, QualityDot } from "@/components/items/item-image";
import { normalizeQuality } from "@/lib/items";

import { CatalogPrice } from "./catalog-price";

/** Sources a tile names at most; the item page lists every way. */
const TILE_SOURCES = 2;

/** The hover card's fields, so it opens without a catalog read. */
export const catalogPreview = (item: CatalogRow) => ({
	description: item.description,
	function: item.effect,
	image: item.image,
	itemId: item.id,
	levelRange: item.levelRange,
	name: plainText(item.name),
	quality: item.quality,
	type: item.type,
	typeExplanation: item.typeExplanation,
});

/**
 * One item of the catalog grid: the picture in the backpack's item frame,
 * the name in its quality colour, its quality and type, where it comes from
 * and its price. The whole card is the link to the item's page; hovering the
 * picture opens the item card.
 */
export function CatalogTile({
	item,
	priority = false,
}: {
	item: CatalogRow;
	priority?: boolean;
}) {
	const name = plainText(item.name);
	const quality = normalizeQuality(item.quality) ?? item.quality;
	const sources = item.sources.filter((s) => s !== "retired");
	return (
		<Link
			className="group flex w-full min-w-0 flex-col overflow-hidden rounded-xl bg-card transition-colors hover:bg-tint-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			href={`/items/${item.slug}` as Route}
		>
			<span
				className="item-frame relative flex aspect-square items-center justify-center p-4"
				{...itemFrame(item.quality)}
			>
				<ItemImg
					alt={name}
					effect={{ fn: item.effect, type: item.type }}
					image={item.image}
					preview={catalogPreview(item)}
					priority={priority}
					quality={item.quality}
					size={160}
					sizes="(min-width: 1280px) 180px, (min-width: 768px) 25vw, 45vw"
				/>
				{item.retired ? (
					<span className="absolute top-2 left-2 rounded-full bg-background/85 px-2 py-0.5 font-medium text-[11px] text-muted-foreground">
						Retired
					</span>
				) : null}
			</span>
			<span className="flex flex-1 flex-col gap-1 p-3">
				<span className="line-clamp-2 font-semibold text-sm leading-snug">
					{name}
				</span>
				<span className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
					<QualityDot quality={item.quality} />
					<span className="truncate">
						{quality ? `${quality} ` : ""}
						{itemTypeName(item.type)}
					</span>
				</span>
				{item.set || item.season ? (
					<span className="truncate text-muted-foreground text-xs">
						{item.set ?? item.season}
					</span>
				) : null}
				{sources.length > 0 ? (
					<span className="mt-auto flex flex-wrap gap-1 pt-1">
						{sources.slice(0, TILE_SOURCES).map((source) => (
							<span
								className="rounded-full bg-muted px-2 py-0.5 text-[11px]"
								key={source}
							>
								{catalogSourceLabel(source)}
							</span>
						))}
						{sources.length > TILE_SOURCES ? (
							<span className="px-1 py-0.5 text-[11px] text-muted-foreground">
								+{sources.length - TILE_SOURCES}
							</span>
						) : null}
					</span>
				) : null}
				<CatalogPrice className="pt-1 text-sm" item={item} />
			</span>
		</Link>
	);
}
