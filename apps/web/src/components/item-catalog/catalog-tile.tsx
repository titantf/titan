"use client";

import { shownName } from "@hype/contracts/colour-codes";
import {
	CATALOG_STATUS_LABEL,
	catalogSourceLabel,
} from "@hype/contracts/item-catalog";
import type { CatalogRow } from "@hype/contracts/item-catalog-schemas";
import { itemTypeName } from "@hype/contracts/item-type-names";
import type { Route } from "next";
import Link from "next/link";

import { QualityDot } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { TileSound } from "@/components/items/preview/tile-sound";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { normalizeQuality } from "@/lib/items";

import { CatalogPrice } from "./catalog-price";

/** Sources a tile names at most; the item page lists every way. */
const TILE_SOURCES = 2;

/**
 * One item of the catalog grid: its tile, the name in its quality colour, its
 * quality and type, where it comes from and its price. The whole card is the
 * link to the item's page; hovering the picture opens the item card. A sound
 * item plays from its picture.
 */
export function CatalogTile({
	item,
	priority = false,
}: {
	item: CatalogRow;
	priority?: boolean;
}) {
	const quality = normalizeQuality(item.quality) ?? item.quality;
	const { sources } = item;
	return (
		<div className="relative flex w-full min-w-0">
			<Link
				className="group flex w-full min-w-0 flex-col overflow-hidden rounded-xl bg-card transition-colors hover:bg-tint-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href={`/items/${item.slug}` as Route}
			>
				<ItemTile
					badge={
						item.status === "gone" ? (
							<span className="absolute top-2 left-2 rounded-full bg-background/85 px-2 py-0.5 font-medium text-[11px] text-muted-foreground">
								{CATALOG_STATUS_LABEL.gone}
							</span>
						) : null
					}
					beside="name and quality"
					item={item}
					label={item.status === "gone" ? CATALOG_STATUS_LABEL.gone : undefined}
					priority={priority}
					size="fill"
					sizes="(min-width: 1280px) 180px, (min-width: 768px) 25vw, 45vw"
					tooltip={false}
				/>
				<span className="flex flex-1 flex-col gap-1 p-3">
					<span className="wrap-anywhere font-semibold text-sm leading-snug">
						<ColouredText text={shownName(item)} />
					</span>
					<span className="flex min-w-0 items-start gap-1.5 text-muted-foreground text-xs">
						{/* As high as a line, so the dot stays at the first one. */}
						<span className="flex h-lh shrink-0 items-center">
							<QualityDot quality={item.quality} />
						</span>
						<span className="wrap-anywhere min-w-0">
							{quality ? `${quality} ` : ""}
							{itemTypeName(item.type)}
						</span>
					</span>
					{item.set || item.season ? (
						<span className="wrap-anywhere text-muted-foreground text-xs">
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
			<TileSound className="inset-x-0 top-0" item={item} />
		</div>
	);
}
