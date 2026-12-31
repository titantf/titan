"use client";

// How one wish looks (#4987), on your own list and on a friend's: number 1 as
// a large card on the colour of its quality, every other one as a row.
import { shownName } from "@hype/contracts/colour-codes";
import { catalogHref } from "@hype/contracts/item-catalog";
import type { Wish } from "@hype/contracts/wishlist";
import { cn } from "@hype/ui/lib/utils";
import { BookOpenIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { QualityTag } from "@/components/items/item-image";
import { ItemName } from "@/components/items/item-name";
import { ItemPicture } from "@/components/items/item-picture";
import { qualityColor } from "@/lib/items";

import { saleLabel, spareLabel } from "./wish-list";

/** The quality's colour as `--q`, for the tints below. */
export const qualityVar = (quality: string) =>
	({ "--q": qualityColor(quality) }) as CSSProperties;

/** The ground behind an item's picture. */
export const QUALITY_TINT =
	"bg-[color-mix(in_srgb,var(--q)_24%,var(--background))]";

const CHIP =
	"inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs";

/** "-20%", nothing at the full price. */
export function SaleChip({ shop }: { shop: Wish["shop"] }) {
	const label = saleLabel(shop);
	return label ? (
		<span
			className={cn(CHIP, "bg-success font-bold text-background tabular-nums")}
		>
			{label}
		</span>
	) : null;
}

/** It has an empty place in the collection book. */
export function BookChip({ children }: { children: string }) {
	return (
		<span className={cn(CHIP, "bg-secondary font-medium")}>
			<BookOpenIcon aria-hidden="true" className="size-3" />
			{children}
		</span>
	);
}

/** How many copies the viewer could give away. */
export function SpareChip({ spare }: { spare: number }) {
	return (
		<span className={cn(CHIP, "bg-success/15 font-medium text-success")}>
			{spareLabel({ spare })}
		</span>
	);
}

/** The buttons of a wish: 44px on a phone, the main one fills the row. */
export const WISH_ACTION = "max-md:h-11 max-md:flex-1";
/** The round ones beside it. */
export const WISH_ICON = "max-md:size-11";

interface EntryProps {
	actions: ReactNode;
	chips?: ReactNode;
	/** How far the row is dragged now, in px; null while it lies still. */
	dy?: number | null;
	/** What to hold it by, on your own list. */
	grip?: ReactNode;
	/** Its place on the list, from 1. */
	place: number;
	wish: Pick<Wish, "item" | "note">;
}

function WishName({
	className,
	item,
}: { className: string } & Pick<Wish, "item">) {
	return (
		<Link
			className={cn(
				"rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring",
				className
			)}
			href={catalogHref(item) as Route}
		>
			<ItemName name={shownName(item)} />
		</Link>
	);
}

const pictureOf = (item: Wish["item"]) => ({ ...item, itemId: item.id });

const heldStyle = (quality: string, dy: number | null) => ({
	...qualityVar(quality),
	...(dy === null ? {} : { transform: `translateY(${dy}px)` }),
});

/** Number 1: what the player wants most. */
function MostWanted({ actions, chips, dy = null, grip, wish }: EntryProps) {
	const { item, note } = wish;
	return (
		<li
			className={cn(
				"relative flex flex-col overflow-hidden rounded-xl bg-[color-mix(in_srgb,var(--q)_16%,var(--background))] md:flex-row",
				dy !== null && "z-10 shadow-lg"
			)}
			data-row={item.id}
			style={heldStyle(item.quality, dy)}
		>
			<div className="relative grid h-44 shrink-0 place-items-center md:h-auto md:min-h-48 md:w-52">
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-0 bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--q)_55%,transparent),transparent)]"
				/>
				<div className="relative grid size-40 place-items-center">
					<ItemPicture item={pictureOf(item)} nameBeside size={160} />
				</div>
			</div>
			<div className="flex min-w-0 flex-1 flex-col items-start justify-center gap-2 p-4 md:pl-2">
				<div className="flex items-center gap-2">
					{grip}
					<span className="font-display font-extrabold text-xl leading-none">
						1
					</span>
					<span className="text-muted-foreground text-sm">Most wanted</span>
				</div>
				<WishName
					className="font-display font-extrabold text-2xl uppercase leading-tight"
					item={item}
				/>
				<div className="flex flex-wrap items-center gap-2">
					<QualityTag quality={item.quality} />
					{chips}
				</div>
				{note ? <p className="break-words text-sm">{note}</p> : null}
				<div className="mt-1 flex w-full items-center gap-1.5">{actions}</div>
			</div>
		</li>
	);
}

/** Number 2 and on. */
function WishRow({ actions, chips, dy = null, grip, place, wish }: EntryProps) {
	const { item, note } = wish;
	return (
		<li
			className={cn(
				"relative flex overflow-hidden rounded-xl",
				// See-through ground would show the rows below it while it moves.
				dy === null ? "bg-tint" : "z-10 bg-muted shadow-lg"
			)}
			data-row={item.id}
			style={heldStyle(item.quality, dy)}
		>
			<div
				className={cn(
					"grid w-20 shrink-0 place-items-center md:min-h-20 md:w-24",
					QUALITY_TINT
				)}
			>
				<div className="grid size-16 place-items-center">
					<ItemPicture item={pictureOf(item)} nameBeside size={64} />
				</div>
			</div>
			<div className="flex min-w-0 flex-1 flex-col gap-2 p-3 md:flex-row md:items-center md:gap-4">
				<div className="flex min-w-0 flex-1 items-center gap-3">
					<div className="flex shrink-0 items-center gap-2 text-muted-foreground">
						{grip}
						<span className="min-w-5 text-center font-display font-extrabold text-lg leading-none">
							{place}
						</span>
					</div>
					<div className="min-w-0 flex-1 space-y-1">
						<WishName className="font-medium text-sm" item={item} />
						<div className="flex flex-wrap items-center gap-2">
							<QualityTag quality={item.quality} />
							{chips}
						</div>
						{note ? (
							<p className="break-words text-muted-foreground text-xs">
								{note}
							</p>
						) : null}
					</div>
				</div>
				<div className="flex shrink-0 items-center gap-1.5">{actions}</div>
			</div>
		</li>
	);
}

/** One wish of a list. */
export function WishEntry(props: EntryProps) {
	return props.place === 1 ? <MostWanted {...props} /> : <WishRow {...props} />;
}

/** The link to the item's window: what it is and where it comes from. */
export const howToGetHref = (item: Pick<Wish["item"], "id" | "name">) =>
	catalogHref(item) as Route;
