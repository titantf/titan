import {
	itemImageUrl,
	normalizeQuality,
	qualityColor,
} from "@hype/contracts/items";
import type { Route } from "next";
import Link from "next/link";
import { type CSSProperties, Suspense } from "react";

import { type ItemCardProps, itemSlots } from "@/lib/item-slots";
import { platform } from "@/lib/platform";
import type { SystemEvent } from "./types";

/**
 * The item frame (item-frame.css) without the site's item pictures: around
 * the plain picture in Titan Desktop, and empty while the site's tile loads.
 */
function PlainTile({
	item,
	picture,
}: {
	item: ItemCardProps;
	picture: boolean;
}) {
	const quality = normalizeQuality(item.quality) ?? "Common";
	const image = picture ? itemImageUrl(item.image) : null;
	return (
		<span
			className="item-frame flex size-10 items-center justify-center overflow-hidden p-0.5"
			data-quality={quality.toLowerCase()}
			style={{ "--q": qualityColor(quality) } as CSSProperties}
			title={picture ? item.name : undefined}
		>
			{image ? (
				// biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event, not a user interaction
				// biome-ignore lint/performance/noImgElement: static item art; the launcher has no image loader
				<img
					alt=""
					className="size-full object-contain"
					decoding="async"
					height={40}
					loading="lazy"
					onError={(event) => {
						event.currentTarget.hidden = true;
					}}
					referrerPolicy="no-referrer"
					src={image.startsWith("/") ? `${platform().origin()}${image}` : image}
					width={40}
				/>
			) : null}
		</span>
	);
}

function ItemLink({ item }: { item: ItemCardProps }) {
	const Tile = itemSlots()?.Tile;
	const quality = normalizeQuality(item.quality) ?? item.quality;
	return (
		<Link
			aria-label={quality ? `${item.name}, ${quality}` : item.name}
			className="block"
			href={item.href as Route}
			prefetch={false}
		>
			{Tile ? (
				<Suspense fallback={<PlainTile item={item} picture={false} />}>
					<Tile {...item} />
				</Suspense>
			) : (
				<PlainTile item={item} picture />
			)}
		</Link>
	);
}

/**
 * The items a system post is about (#840), under its banner: up to six tiles
 * in their quality colours, each opening its item, and "+N more" to the
 * event's own page. The row wraps, so a phone never scrolls sideways. Nothing
 * for a post without items, such as one from before the items were stored.
 */
export function PostItems({ event }: { event: SystemEvent }) {
	const { href, items } = event;
	if (!items || items.list.length === 0) {
		return null;
	}
	return (
		<ul
			aria-label="Items"
			className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 px-1"
		>
			{items.list.map((item) => (
				// Two copies of one item can open the same page.
				<li key={`${items.list.indexOf(item)}:${item.href}`}>
					<ItemLink item={item} />
				</li>
			))}
			{items.more > 0 ? (
				<li>
					<Link
						className="flex h-10 items-center rounded-md px-2 font-medium text-muted-foreground text-xs tabular-nums hover:bg-muted hover:text-foreground"
						href={href as Route}
						prefetch={false}
					>
						+{items.more.toLocaleString("en-US")} more
					</Link>
				</li>
			) : null}
		</ul>
	);
}
