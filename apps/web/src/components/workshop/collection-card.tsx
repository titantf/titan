// Presentational pieces of workshop collections (server-safe, no hooks).
import type { CollectionCard as CollectionCardData } from "@hype/contracts/workshop-social";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import { LayersIcon, LibraryIcon, StarIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Num } from "@/components/core/num";
import { countLabel } from "@/lib/format";

/** Tint of the player's accent: the mark of a staff pick. */
export const FEATURED_BADGE = "bg-brand/15 text-brand-text";

function Tile({
	className,
	src,
	priority,
}: {
	className?: string;
	src: string;
	priority: boolean;
}) {
	return (
		// biome-ignore lint/performance/noImgElement: arbitrary user-provided image hosts
		<img
			alt=""
			className={cn("size-full min-h-0 min-w-0 object-cover", className)}
			fetchPriority={priority ? "high" : undefined}
			height={200}
			loading={priority ? "eager" : "lazy"}
			src={src}
			width={200}
		/>
	);
}

/**
 * The face of a collection: the owner's cover when they set one, else a mosaic
 * of the first four thumbnails. Fewer pictures still fill the square: one takes
 * all of it, two a half each, of three the first a half.
 */
export function CollectionMosaic({
	card,
	priority = false,
	className,
}: {
	card: Pick<CollectionCardData, "cover" | "thumbnails">;
	priority?: boolean;
	className?: string;
}) {
	const { cover } = card;
	const thumbnails = card.thumbnails.filter(Boolean).slice(0, 4);
	const frame = cn(
		"relative aspect-square overflow-hidden rounded-lg bg-muted",
		className
	);
	const ownCover = cover && cover !== thumbnails[0] ? cover : "";
	const single = ownCover || (thumbnails.length === 1 ? thumbnails[0] : "");
	if (single) {
		return (
			<div className={frame}>
				<Tile priority={priority} src={single} />
			</div>
		);
	}
	if (thumbnails.length === 0) {
		return (
			<div className={frame}>
				<LibraryIcon className="absolute inset-0 m-auto size-8 text-muted-foreground" />
			</div>
		);
	}
	return (
		<div className={cn(frame, "grid grid-cols-2 grid-rows-2 gap-0.5")}>
			{thumbnails.map((src, n) => (
				<Tile
					className={cn(n < 4 - thumbnails.length && "row-span-2")}
					// biome-ignore lint/suspicious/noArrayIndexKey: fixed cells, the same thumbnail may repeat
					key={n}
					priority={priority}
					src={src}
				/>
			))}
		</div>
	);
}

/** Item and favourite counts with their icons (text, not colour, carries them). */
export function CollectionCounts({
	card,
	className,
}: {
	card: Pick<CollectionCardData, "favouriteCount" | "itemCount">;
	className?: string;
}) {
	return (
		<p
			className={cn(
				"flex items-center gap-3 text-muted-foreground text-xs tabular-nums",
				className
			)}
		>
			<span className="inline-flex items-center gap-1">
				<LayersIcon aria-hidden="true" className="size-3.5" />
				{countLabel(card.itemCount, "item")}
			</span>
			<span className="inline-flex items-center gap-1">
				<StarIcon aria-hidden="true" className="size-3.5" />
				<span className="sr-only">Favourites:</span>
				<Num value={card.favouriteCount} />
			</span>
		</p>
	);
}

export function CollectionBadges({
	card,
	onMedia = false,
}: {
	card: Pick<CollectionCardData, "featured" | "visibility">;
	/** Rendered over the mosaic: needs a solid surface. */
	onMedia?: boolean;
}) {
	if (!(card.featured || card.visibility === "unlisted")) {
		return null;
	}
	return (
		<span className="flex flex-wrap gap-1">
			{card.featured ? (
				<Badge
					className={cn(
						FEATURED_BADGE,
						onMedia && "bg-brand text-brand-foreground"
					)}
				>
					Featured
				</Badge>
			) : null}
			{card.visibility === "unlisted" ? (
				<Badge
					className={cn(onMedia && "bg-background/90")}
					variant="secondary"
				>
					Unlisted
				</Badge>
			) : null}
		</span>
	);
}

/** A collection in a grid. The whole card is one link. */
export function CollectionCard({
	card,
	priority = false,
	level = 2,
}: {
	card: CollectionCardData;
	priority?: boolean;
	/** Heading level of the title (3 inside a titled row). */
	level?: 2 | 3;
}) {
	const Title = level === 2 ? "h2" : "h3";
	return (
		<Link
			className="group flex flex-col gap-2 rounded-xl bg-card p-2 transition-colors hover:bg-tint-strong"
			href={`/workshop/collections/${card.id}` as Route}
		>
			<div className="relative">
				<CollectionMosaic card={card} priority={priority} />
				<div className="absolute top-2 left-2">
					<CollectionBadges card={card} onMedia />
				</div>
			</div>
			<div className="min-w-0 space-y-1 px-1 pb-1">
				<Title className="truncate font-medium text-sm">{card.title}</Title>
				<p className="truncate text-muted-foreground text-xs">
					by {card.author.name}
				</p>
				<CollectionCounts card={card} />
			</div>
		</Link>
	);
}

export function CollectionGrid({ children }: { children: ReactNode }) {
	return (
		<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
			{children}
		</div>
	);
}
