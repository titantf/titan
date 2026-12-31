import {
	petDexNumber,
	petPagePath,
	petPicture,
} from "@hype/contracts/pets/picture";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { ItemPicture } from "@/components/items/item-picture";
import { formatNumber } from "@/lib/format";

import type { DexMine } from "./dex-list";

/** What a screen reader hears of the viewer's own ones. */
function foundNote({ found, now }: DexMine): string {
	if (!found) {
		return "not found yet";
	}
	return now > 0 ? "found" : "found before, not in the inventory now";
}

/** Not found: only the shape. Had before, not now: dimmed. */
function pictureLook(mine: DexMine | undefined): string {
	if (!mine || mine.now > 0) {
		return "";
	}
	return mine.found
		? "opacity-60"
		: "opacity-40 brightness-0 dark:opacity-25 dark:invert";
}

/**
 * One species of the Petdex (#3608), a link to its page: on /pets, in the pet
 * book of a player and in the search of the Item Catalog.
 */
export function SpeciesCard({
	children,
	id,
	isNew = false,
	mine,
	name,
	priority = false,
}: {
	/** Quiet lines under the name. */
	children?: ReactNode;
	id: number;
	/** Draws the "New" mark. */
	isNew?: boolean;
	/** What the viewer, or the book's player, has of it. */
	mine?: DexMine;
	name: string;
	/** Above the fold: its picture loads first. */
	priority?: boolean;
}) {
	const copies = mine && mine.now > 1 ? formatNumber(mine.now) : null;
	const said = [
		name,
		copies ? `${copies} copies` : null,
		mine ? foundNote(mine) : null,
		isNew ? "new" : null,
	]
		.filter(Boolean)
		.join(", ");
	return (
		<Link
			className="group relative flex h-full w-full min-w-0 flex-col overflow-hidden rounded-xl bg-card transition-colors hover:bg-tint-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			href={petPagePath({ name }) as Route}
			prefetch={false}
		>
			<span className="relative flex aspect-square items-center justify-center p-3">
				<span
					className={cn(
						"flex size-full items-center justify-center",
						pictureLook(mine)
					)}
				>
					<ItemPicture
						item={{ image: petPicture({ name }), itemId: null, name }}
						nameBeside
						preview={false}
						priority={priority}
						size={128}
						sizes="(min-width: 1280px) 180px, (min-width: 768px) 25vw, 45vw"
					/>
				</span>
				{isNew ? (
					<span
						aria-hidden="true"
						className="absolute top-2 left-2 inline-flex h-4 items-center rounded-full bg-brand px-1.5 font-bold text-[10px] text-brand-foreground leading-none"
					>
						New
					</span>
				) : null}
				{copies ? (
					<span
						aria-hidden="true"
						className="absolute right-2 bottom-2 rounded bg-background/90 px-1 font-semibold text-[11px] text-foreground tabular-nums leading-4"
					>
						x{copies}
					</span>
				) : null}
			</span>
			<span className="flex flex-1 flex-col gap-0.5 px-3 pb-3">
				<span className="font-mono text-[11px] text-muted-foreground tabular-nums">
					{petDexNumber(id)}
				</span>
				<span
					aria-hidden="true"
					className="wrap-anywhere font-semibold text-sm leading-snug"
				>
					{name}
				</span>
				<span className="sr-only">{said}</span>
				{children ? (
					<span className="text-muted-foreground text-xs">{children}</span>
				) : null}
			</span>
		</Link>
	);
}

/**
 * A card away from the screen is styled and laid out once it comes near: all
 * of them at once are 2,400 elements, half a second of work for a slow phone
 * before the page shows (#1459). The margin keeps the focus ring whole.
 */
export const LATE_CARD =
	"[contain-intrinsic-block-size:auto_15rem] [content-visibility:auto] [overflow-clip-margin:0.75rem]";

/** The grid of species cards; each card is an <li className="flex">. */
export const SPECIES_GRID =
	"grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 xl:grid-cols-6";
