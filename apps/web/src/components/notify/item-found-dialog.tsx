"use client";

import { plainText } from "@hype/contracts/colour-codes";
/**
 * "You have found a new item!": TF2's item-found window, on the site. It
 * opens when you have items that reached you while you were away (play-time
 * drops, gifts, birthday gifts, rewards from staff or the community). Seeing
 * an item here counts: the game will not announce it again when you join.
 *
 * Each item gets a reveal (item-reveal.tsx): it drops onto light and rays in
 * its quality colour, bigger for rarer items, and rarer items come last.
 * Up to five items: one at a time, Next between them, like the game. More
 * than five (a long time away): one window with all of them in a grid.
 * Closing early only counts the items you have seen; the rest wait.
 */
import {
	FOUND_HEADLINES,
	FOUND_LINES,
	type FoundItem,
} from "@hype/contracts/found";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { qualityColor } from "@/lib/items";
import {
	GAME_BODY,
	GAME_BUTTON,
	GAME_BUTTON_MAIN,
	GAME_KICKER,
	GAME_PANEL,
	GAME_TITLE,
} from "./game-look";
import { ItemReveal, QualityPill, RevealLine, revealTier } from "./item-reveal";

// The wire shape and the wording per way of getting it live in
// `@hype/contracts/found` (GET /api/inventory/found).
export type { FoundItem, FoundMethod } from "@hype/contracts/found";

/** The game's wording, per way of getting it. */
const HEADLINE = FOUND_HEADLINES;

const STEP_LIMIT = 5;
const GRID_LIMIT = 12;

/**
 * `item.itemId` is the inventory row, not the catalog item, so the preview
 * card is built from the name, picture and quality alone.
 */
function ItemTile({
	item,
	preview = true,
	size,
}: {
	item: FoundItem;
	preview?: boolean;
	size: number;
}) {
	const frame = itemFrame(item.quality);
	return (
		<span
			className="item-frame flex shrink-0 items-center justify-center bg-black/25 p-[10%]"
			data-quality={frame["data-quality"]}
			style={{ ...frame.style, height: size, width: size }}
		>
			<ItemImg
				alt={plainText(item.name)}
				color={item.color}
				image={item.image}
				preview={preview ? { name: item.name } : false}
				quality={item.quality}
				size={size}
			/>
		</span>
	);
}

function StepView({
	item,
	index,
	total,
}: {
	item: FoundItem;
	index: number;
	total: number;
}) {
	return (
		<div className="flex flex-col items-center gap-3 text-center">
			<p className={GAME_KICKER}>
				New item{total > 1 ? ` · ${index + 1} of ${total}` : ""}
			</p>
			<DialogTitle className={cn(GAME_TITLE, "text-lg leading-tight")}>
				{HEADLINE[item.method]}
			</DialogTitle>
			{/* key: each item gets its own reveal when Next is pressed. */}
			<div className="-my-8" key={item.id}>
				<ItemReveal quality={item.quality}>
					<ItemTile item={item} preview={false} size={168} />
				</ItemReveal>
			</div>
			<RevealLine
				className="flex flex-col items-center gap-1.5"
				key={`${item.id}-name`}
			>
				<p
					className="font-display font-extrabold text-2xl leading-tight"
					style={{ color: qualityColor(item.quality) }}
				>
					<ColouredText text={item.name} />
				</p>
				<QualityPill quality={item.quality} />
				<DialogDescription className={cn(GAME_BODY, "text-[13px]")}>
					{item.method === "gift" && item.from
						? `From ${item.from}`
						: METHOD_LINE[item.method]}
				</DialogDescription>
			</RevealLine>
		</div>
	);
}

/** One plain line on where it came from, under the name. */
const METHOD_LINE = FOUND_LINES;

function GridView({ items }: { items: FoundItem[] }) {
	// Rarest first into the grid, then they land rarest last.
	const byRarity = [...items].sort(
		(a, b) => revealTier(b.quality) - revealTier(a.quality)
	);
	const shown = byRarity.slice(0, GRID_LIMIT).reverse();
	const more = items.length - shown.length;
	return (
		<div className="flex flex-col items-center gap-3 text-center">
			<p className={GAME_KICKER}>New items</p>
			<DialogTitle className={cn(GAME_TITLE, "text-lg leading-tight")}>
				You found {items.length} new items while you were away
			</DialogTitle>
			<ul className="grid grid-cols-4 gap-2">
				{/* The tiles land one after another, rarest last for the finish. */}
				{shown.map((item, i) => (
					<li
						className="fade-in-0 zoom-in-50 animate-in duration-300 motion-reduce:animate-none"
						key={item.id}
						style={{ animationDelay: `${i * 70}ms`, animationFillMode: "both" }}
					>
						<ItemTile item={item} size={64} />
						<span className="sr-only">
							<ColouredText text={item.name} />
						</span>
					</li>
				))}
			</ul>
			<DialogDescription className={cn(GAME_BODY, "text-[13px]")}>
				{more > 0
					? `And ${more} more in your backpack.`
					: "All in your backpack."}
			</DialogDescription>
		</div>
	);
}

export function ItemFoundDialog({
	items: given,
	onSeen,
}: {
	items: FoundItem[];
	/** Called once, when the window closes, with the ids the player saw. */
	onSeen: (ids: string[]) => void;
}) {
	// The best is saved for last: rarer items come later (stable within a tier).
	const items = [...given].sort(
		(a, b) => revealTier(a.quality) - revealTier(b.quality)
	);
	const [open, setOpen] = useState(items.length > 0);
	const [index, setIndex] = useState(0);
	const grid = items.length > STEP_LIMIT;
	const item = items[index];
	const last = grid || index >= items.length - 1;

	const close = () => {
		const seen = grid ? items : items.slice(0, index + 1);
		setOpen(false);
		onSeen(seen.map((i) => i.id));
	};

	if (!item) {
		return null;
	}
	return (
		<Dialog
			onOpenChange={(next) => {
				if (!next) {
					close();
				}
			}}
			open={open}
		>
			<DialogContent
				className={cn("gap-5 p-5 sm:max-w-md", GAME_PANEL)}
				showCloseButton={false}
			>
				{grid ? (
					<GridView items={items} />
				) : (
					<StepView index={index} item={item} total={items.length} />
				)}
				<div className="flex flex-wrap items-center justify-center gap-2">
					<Link
						className={GAME_BUTTON}
						href={"/inventory" as Route}
						onClick={close}
						prefetch={false}
					>
						Open backpack
					</Link>
					<button
						className={GAME_BUTTON_MAIN}
						onClick={() => (last ? close() : setIndex(index + 1))}
						type="button"
					>
						{last ? "OK" : "Next"}
					</button>
				</div>
				<p className="text-center text-[#a89c86] text-[11px]">
					Seen here, so the game won't show{" "}
					{grid || items.length > 1 ? "these" : "it"} again when you join.
				</p>
			</DialogContent>
		</Dialog>
	);
}
