"use client";

import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Suspense } from "react";
import { useLazyDialogState } from "@/components/core/lazy-dialog";
import { itemFacts, itemLabel } from "@/components/items/item-words";
import { PlainTile } from "@/components/items/plain-tile";
import { formatNumber } from "@/lib/format";
import {
	type ItemCardProps,
	type ItemTileProps,
	itemSlots,
} from "@/lib/item-slots";
import { useLeadPost } from "./lead-post";
import type { SystemEvent } from "./types";

const PostItemsDialog = dynamic(
	() => import("./post-items-dialog").then((m) => m.PostItemsDialog),
	{ ssr: false }
);

/**
 * React sends the parts of a long page after its text, hidden until the page
 * runs their scripts. What waits for them on the first screen is the tile
 * itself there, so its picture shows with the text (#1459). A browser that
 * still loads the tile's code draws the empty frame.
 */
const ON_SERVER = typeof window === "undefined";

/**
 * An item of a feed post, as wide as its box: the site's own tile with its
 * preview, or the plain tile in Titan Desktop. `quiet` for a tile beside a
 * link that already names the item.
 */
export function ItemLink({
	item,
	quiet = false,
	size,
}: Pick<ItemTileProps, "size"> & { item: ItemCardProps; quiet?: boolean }) {
	const early = useLeadPost() !== "below";
	const Tile = itemSlots()?.Tile;
	const words = [itemLabel(item), itemFacts(item)];
	const tile = Tile ? <Tile {...item} priority={early} size={size} /> : null;
	return (
		<Link
			aria-hidden={quiet || undefined}
			aria-label={words.filter(Boolean).join(", ")}
			className="relative block"
			href={item.href as Route}
			prefetch={false}
			tabIndex={quiet ? -1 : undefined}
		>
			{tile ? (
				<Suspense
					fallback={
						early && ON_SERVER ? (
							tile
						) : (
							<PlainTile item={item} picture={false} size={size} />
						)
					}
				>
					{tile}
				</Suspense>
			) : (
				<PlainTile item={item} size={size} />
			)}
		</Link>
	);
}

/** How many items a post is about besides the one it shows. */
export const moreItems = ({ items }: SystemEvent): number =>
	items
		? items.list.slice(1).reduce((sum, item) => sum + (item.count ?? 1), 0) +
			items.more
		: 0;

/**
 * "+4 more" on a post's banner: opens the list of all its items. Beside a line
 * that names items itself (`named`) it says "Show all 7": that line has its own
 * "and 3 more", and two different counts side by side read as a mistake.
 */
export function MoreItems({
	event,
	named = false,
}: {
	event: SystemEvent;
	named?: boolean;
}) {
	const { isOpen, mounted, setOpen } = useLazyDialogState();
	const more = moreItems(event);
	if (more === 0) {
		return null;
	}
	return (
		<>
			<button
				aria-expanded={isOpen}
				aria-haspopup="dialog"
				className="ann-more"
				onClick={() => setOpen(true)}
				type="button"
			>
				{named ? (
					<>
						Show all {formatNumber(more + (event.items?.list[0]?.count ?? 1))}
						<span className="sr-only"> items</span>
					</>
				) : (
					<>
						+{formatNumber(more)} more
						<span className="sr-only">: show all items</span>
					</>
				)}
			</button>
			{mounted ? (
				<PostItemsDialog event={event} onOpenChange={setOpen} open={isOpen} />
			) : null}
		</>
	);
}
