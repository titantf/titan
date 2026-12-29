"use client";

// The links and the collection book action of an item (#1619), the same in the
// item popover and the item window: tiles of an icon and one short word, three
// to a row and never more than two rows.
import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import { BookPlusIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { lazy, Suspense, useState } from "react";

import { itemPreviewHandle } from "../preview/handle";
import { askAddToBook, type BookCopy } from "./add-to-book";
import { type PlacedItem, placeTiles, tileSpan } from "./place-tiles";
import { TILE, TileFace } from "./tile-face";
import { useItemPlaces } from "./use-item-places";

/* What one press does with an item you own: loaded for such an item. */
const ActTile = lazy(() =>
	import("./act-tile").then((m) => ({ default: m.ActTile }))
);
/* The question before a copy goes in the book: a chunk of its own. */
const AddToBookDialog = dynamic(
	() => import("./add-to-book-dialog").then((m) => m.AddToBookDialog),
	{ ssr: false }
);

const LOOK = {
	// The popover is TF2's dark panel in both site themes.
	popover: {
		grid: "item-tip-extra",
		pending: "min-h-[92px]",
		tile: "bg-[#776b5f]/35 text-[#ebe2ca] hover:bg-[#8c7f71] focus-visible:outline-[#99ccff]",
	},
	window: {
		grid: "sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none",
		pending: "min-h-[92px] sm:min-h-11",
		tile: "bg-tint sm:col-span-1 text-foreground hover:bg-tint/70 focus-visible:outline-ring",
	},
} as const;

const closePopover = () => {
	if (itemPreviewHandle.isOpen) {
		itemPreviewHandle.close();
	}
};

export function ItemPlaceLinks({
	copy,
	onDone,
	place,
	quality,
	...item
}: PlacedItem & {
	/** Id or serial of the copy shown: what every action here is about. */
	copy?: number | string | null;
	/** Closes the window after a link or after the copy went in the book. */
	onDone?: () => void;
	place: "popover" | "window";
	quality?: string | null;
}) {
	const { data, isLoading } = useItemPlaces(item.itemId, copy);
	const here = usePathname();
	const [adding, setAdding] = useState<BookCopy | null>(null);
	const tiles = placeTiles(item, data, here);
	const copyId = data?.book?.copyId;
	if (tiles.length === 0 && !copyId) {
		return null;
	}
	const look = LOOK[place];
	// The first tiles keep their place while the others are read. An item that
	// is not a copy mostly gets three links, one row; a copy gets two rows.
	const count = isLoading ? 3 : tiles.length + (copyId ? 1 : 0);
	const leave = place === "popover" ? closePopover : onDone;
	const add = (id: string) => {
		const asked: BookCopy = {
			id,
			name: [quality, plainText(item.name)].filter(Boolean).join(" "),
			xp: data?.book?.xp ?? 0,
		};
		if (place === "window") {
			setAdding(asked);
			return;
		}
		// The popover is gone as soon as the pointer leaves it: asked apart.
		closePopover();
		askAddToBook(asked);
	};
	return (
		<nav
			aria-label="This item on the site"
			className={cn(
				"grid grid-cols-6 content-start gap-1",
				look.grid,
				isLoading && (copy ? look.pending : "min-h-11")
			)}
		>
			{tiles.map(({ href, name, ...face }, index) => {
				const className = cn(TILE, tileSpan(index, count), look.tile);
				const link = (
					<Link
						aria-label={name}
						className={className}
						href={href as Route}
						key={face.label}
						onClick={leave}
						prefetch={false}
						title={name}
					>
						<TileFace {...face} />
					</Link>
				);
				// The window has these buttons itself.
				return data && face.label === "Inventory" && place === "popover" ? (
					<Suspense fallback={link} key={face.label}>
						<ActTile
							className={className}
							copy={copy}
							detail={face.detail}
							itemId={data.itemId}
							link={link}
							onPress={closePopover}
						/>
					</Suspense>
				) : (
					link
				);
			})}
			{copyId ? (
				<button
					className={cn(TILE, tileSpan(count - 1, count), look.tile)}
					onClick={() => add(copyId)}
					title="Add this copy to your collection book"
					type="button"
				>
					<TileFace icon={BookPlusIcon} label="Add to book" />
				</button>
			) : null}
			{adding ? (
				<AddToBookDialog
					copy={adding}
					onClose={() => setAdding(null)}
					onDone={onDone}
				/>
			) : null}
		</nav>
	);
}
