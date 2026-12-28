"use client";

/**
 * The new items window: items that reached the player outside a game moment
 * (play-time drops, gifts, birthday gifts, rebirth chests, rewards from staff
 * or the community). Titan's own dialog, buttons and type, in light and dark;
 * on a phone it is a bottom drawer, half the screen at most, scrolling inside
 * (dialog.tsx). Seeing an item here counts: the game will not announce it
 * again when the player joins.
 *
 * Every item says what the player did for it ("Reached level 42"), in the
 * site's one wording (@hype/contracts/found-source, #1963), with a link when
 * that has a page. Identical items (same name, quality, picture, way, source
 * and sender, and the same level, effect, paint, head and wear) are one tile
 * with a count, such as "Legendary Chest x29". Up to five tiles: one at a
 * time, each with a reveal (item-reveal.tsx), rarer ones last, Next between
 * them. More: one grid under a heading per source, the rarest first. Closing
 * early only counts the items the player has seen. One at a time, an item can
 * be opened, used or equipped right here (#2030); the rest comes after that.
 */
import {
	FOUND_HEADLINES,
	type FoundItem,
	type FoundMethod,
} from "@hype/contracts/found";
import { foundGroup, foundHref, foundLine } from "@hype/contracts/found-source";
import { sourceKey } from "@hype/contracts/item-source";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useRef, useState } from "react";
import { ItemActButton } from "@/components/inventory/item-act-button";
import { QualityTag } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { normalizeQuality } from "@/lib/items";
import { ItemReveal, RevealLine, revealTier } from "./item-reveal";

// The wire shape and the wording per way of getting it live in
// `@hype/contracts/found` (GET /api/inventory/found).
export type { FoundItem, FoundMethod } from "@hype/contracts/found";

const STEP_LIMIT = 5;
/** Tiles that land one after another; the rest land with the last of them. */
const LANDING_LIMIT = 12;

/** Identical items, shown once with a count. */
export interface FoundGroup {
	ids: string[];
	item: FoundItem;
	key: string;
}

/** Group identical items; rarer groups come last (stable within a tier). */
export function groupFound(items: readonly FoundItem[]): FoundGroup[] {
	const groups = new Map<string, FoundGroup>();
	for (const item of items) {
		const key = JSON.stringify([
			item.name,
			item.quality,
			item.image,
			item.color ?? null,
			item.method,
			item.from ?? null,
			sourceKey(item.earned),
			item.level ?? null,
			item.unusual?.id ?? null,
			item.paint?.spec ?? null,
			item.head ?? null,
			item.wear ?? null,
		]);
		const group = groups.get(key);
		if (group) {
			group.ids.push(item.id);
		} else {
			groups.set(key, { ids: [item.id], item, key });
		}
	}
	return [...groups.values()].sort(
		(a, b) => revealTier(a.item.quality) - revealTier(b.item.quality)
	);
}

/** The tiles of one source, under its heading in the grid. */
export interface SourceSection {
	/** Items, counting every copy of a tile. */
	count: number;
	/** Tiles in the sections above. */
	first: number;
	/** One of its items, for the heading: they all came the same way. */
	item: FoundItem;
	key: string;
	tiles: FoundGroup[];
}

/** The grid's sections: one per source, the rarest item's first. */
export function sourceSections(groups: readonly FoundGroup[]): SourceSection[] {
	const sections = new Map<string, FoundGroup[]>();
	for (const group of [...groups].reverse()) {
		const { earned, from, method } = group.item;
		// What nobody wrote down is told by the way it came, and gifts by sender.
		const key = sourceKey(earned) || JSON.stringify([method, from ?? null]);
		sections.set(key, [...(sections.get(key) ?? []), group]);
	}
	let first = 0;
	return [...sections].flatMap(([key, tiles]) => {
		const item = tiles[0]?.item;
		if (!item) {
			return [];
		}
		const section = {
			count: tiles.reduce((n, tile) => n + tile.ids.length, 0),
			first,
			item,
			key,
			tiles,
		};
		first += tiles.length;
		return [section];
	});
}

/** The headline of a stack, where the game's wording is about one item. */
const PLURAL_HEADLINES: Partial<Record<FoundMethod, string>> = {
	drop: "You have found new items!",
	gift: "You received gifts!",
	reward: "You earned rewards!",
	staff: "You have been given items",
};

function headline(method: FoundMethod, count: number): string {
	const plural = count > 1 ? PLURAL_HEADLINES[method] : undefined;
	return plural ?? FOUND_HEADLINES[method];
}

/** The grid's headline: what they are for when they are all rebirth chests. */
function gridHeadline(groups: readonly FoundGroup[], total: number): string {
	if (groups.every((g) => g.item.method === "rebirth")) {
		return FOUND_HEADLINES.rebirth;
	}
	return `You have ${total} new items`;
}

/**
 * The found copy in the site's item tile. The grid shows the count in the
 * corner; one at a time, the name under the tile carries it. `item.itemId` is
 * the inventory row, `item.catalogId` the item itself: the preview card reads
 * the rest from the catalog. A stack has no serial of its own.
 */
function FoundTile({
	group,
	size,
	step = false,
}: {
	group: FoundGroup;
	size: number;
	/** One at a time, in the reveal: no count, no preview card. */
	step?: boolean;
}) {
	const { ids, item } = group;
	return (
		<ItemTile
			count={step ? undefined : ids.length}
			item={{
				...item,
				function: item.color,
				itemId: item.catalogId ?? null,
				serial: ids.length > 1 ? null : item.serial,
			}}
			preview={!step}
			size={size}
			tooltip={false}
		/>
	);
}

/** What the player did, as a link when that has a page. */
function SourceText({
	children,
	item,
	onLeave,
}: {
	children: ReactNode;
	item: FoundItem;
	/** The link leaves the window. */
	onLeave: () => void;
}) {
	const href = foundHref(item);
	return href ? (
		<Link
			className="underline underline-offset-4 hover:text-foreground"
			href={href as Route}
			onClick={onLeave}
			prefetch={false}
		>
			{children}
		</Link>
	) : (
		children
	);
}

function StepView({
	group,
	index,
	onLeave,
	total,
}: {
	group: FoundGroup;
	index: number;
	onLeave: () => void;
	total: number;
}) {
	const { item } = group;
	const count = group.ids.length;
	const quality = normalizeQuality(item.quality);
	return (
		<>
			<DialogHeader className="items-center text-center">
				<DialogTitle className="text-balance">
					{headline(item.method, count)}
				</DialogTitle>
				{total > 1 ? (
					<p className="text-muted-foreground text-xs tabular-nums">
						{index + 1} of {total}
					</p>
				) : null}
			</DialogHeader>
			<div className="flex flex-col items-center gap-2 text-center">
				{/* key: each tile gets its own reveal when Next is pressed. */}
				<div className="-my-6" key={group.key}>
					<ItemReveal quality={item.quality} rays={false} size={112}>
						<FoundTile group={group} size={112} step />
					</ItemReveal>
				</div>
				<RevealLine
					className="flex flex-col items-center gap-1.5"
					key={`${group.key}-name`}
				>
					<p className="font-display font-extrabold text-xl leading-tight">
						<ColouredText text={item.name} />
						{count > 1 ? (
							<span className="text-muted-foreground tabular-nums">
								{` x${count}`}
							</span>
						) : null}
					</p>
					{quality ? <QualityTag quality={quality} /> : null}
					<DialogDescription>
						<SourceText item={item} onLeave={onLeave}>
							{foundLine(item)}
						</SourceText>
					</DialogDescription>
				</RevealLine>
			</div>
		</>
	);
}

function GridView({
	groups,
	onLeave,
}: {
	groups: FoundGroup[];
	onLeave: () => void;
}) {
	const total = groups.reduce((n, g) => n + g.ids.length, 0);
	return (
		<>
			<DialogHeader className="items-center text-center">
				<DialogTitle className="text-balance">
					{gridHeadline(groups, total)}
				</DialogTitle>
				<DialogDescription>All in your backpack.</DialogDescription>
			</DialogHeader>
			<div className="grid gap-4">
				{sourceSections(groups).map(({ count, first, item, key, tiles }) => (
					<section key={key}>
						<h3 className="mb-2 text-pretty font-medium text-sm">
							<SourceText item={item} onLeave={onLeave}>
								{foundGroup(item)}
							</SourceText>
							<span className="font-normal text-muted-foreground tabular-nums">
								{`: ${count} ${count === 1 ? "item" : "items"}`}
							</span>
						</h3>
						<ul className="flex flex-wrap gap-2">
							{tiles.map((group, i) => (
								<li
									className="fade-in-0 zoom-in-50 animate-in duration-300 motion-reduce:animate-none"
									key={group.key}
									style={{
										animationDelay: `${Math.min(first + i, LANDING_LIMIT) * 70}ms`,
										animationFillMode: "both",
									}}
								>
									<FoundTile group={group} size={64} />
								</li>
							))}
						</ul>
					</section>
				))}
			</div>
		</>
	);
}

/** The left button of the footer: what the item is for, or the backpack. */
function FoundAct({
	item,
	onClose,
	onLeave,
}: {
	/** The item on show, one at a time. */
	item: FoundItem | null;
	onClose: () => void;
	/** Another window opens over this one. */
	onLeave: () => void;
}) {
	const backpack = (
		<Button
			nativeButton={false}
			onClick={onClose}
			render={<Link href={"/inventory" as Route} prefetch={false} />}
			variant="outline"
		>
			Open backpack
		</Button>
	);
	return item?.catalogId ? (
		<ItemActButton
			copyId={item.itemId}
			itemId={item.catalogId}
			key={item.id}
			onLeave={onLeave}
			otherwise={backpack}
			size="default"
			variant="outline"
		/>
	) : (
		backpack
	);
}

export function ItemFoundDialog({
	items,
	onSeen,
}: {
	items: FoundItem[];
	/**
	 * Called once, when the window closes, with the ids the player saw. `more`:
	 * the player opened or used one of them, and the others are still to come.
	 */
	onSeen: (ids: string[], more: boolean) => void;
}) {
	const groups = groupFound(items);
	const [open, setOpen] = useState(groups.length > 0);
	const [index, setIndex] = useState(0);
	// Not the first tile: its card would open over the list.
	const nextButton = useRef<HTMLButtonElement>(null);
	const grid = groups.length > STEP_LIMIT;
	const group = groups[index];
	const last = grid || index >= groups.length - 1;

	const leave = (more: boolean) => {
		const seen = grid ? groups : groups.slice(0, index + 1);
		setOpen(false);
		onSeen(
			seen.flatMap((g) => g.ids),
			more
		);
	};
	const close = () => leave(false);

	if (!group) {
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
			<DialogContent className="sm:max-w-md" initialFocus={nextButton}>
				{grid ? (
					<GridView groups={groups} onLeave={close} />
				) : (
					<StepView
						group={group}
						index={index}
						onLeave={close}
						total={groups.length}
					/>
				)}
				{/* -bottom-4: sticky counts from inside the window's padding. The
				    window's own colour: that one shows beside it at a scrollbar. */}
				<DialogFooter className="max-md:flex-row max-md:*:flex-1 md:sticky md:-bottom-4 md:z-10 md:bg-popover">
					<FoundAct
						item={grid ? null : group.item}
						onClose={close}
						onLeave={() => leave(true)}
					/>
					<Button
						onClick={() => (last ? close() : setIndex(index + 1))}
						ref={nextButton}
					>
						{last ? "Done" : "Next"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
