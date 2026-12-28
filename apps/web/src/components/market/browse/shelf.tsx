"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { MarketItem } from "@hype/contracts/market";
import { shinyName, shownCopyName } from "@hype/contracts/shiny";
import { unusualLine } from "@hype/contracts/unusual-effects";
import Link from "next/link";
import type { ReactNode } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { itemFrame, QualityTag } from "@/components/items/item-image";
import { ItemPicture } from "@/components/items/item-picture";
import { ShinyMark } from "@/components/items/shiny-mark";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { itemHref } from "./market-card";

/**
 * A titled row above the grid that scrolls sideways. Render it only with
 * content: an empty shelf is left out of the page by its caller.
 */
export function Shelf({
	id,
	title,
	hint,
	action,
	children,
}: {
	id: string;
	title: string;
	/** One short line of what the row is. */
	hint?: string;
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section aria-labelledby={`${id}-title`} className="min-w-0">
			<div className="flex items-end justify-between gap-3 pb-2">
				<div className="min-w-0">
					<h2
						className="font-display font-extrabold text-xl uppercase leading-none"
						id={`${id}-title`}
					>
						{title}
					</h2>
					{hint ? (
						<p className="pt-1 text-muted-foreground text-xs">{hint}</p>
					) : null}
				</div>
				{action}
			</div>
			{/* Bleeds to the page edge on a phone, so a half card shows there is more. */}
			<ul className="page-bleed relative flex snap-x scroll-px-[calc(var(--spacing)*4+var(--page-side,0rem))] gap-2 overflow-x-auto pt-1 pb-2 md:-mx-1 md:scroll-px-1 md:px-1">
				{children}
			</ul>
		</section>
	);
}

/**
 * One item on a shelf: the art in its quality frame, with the purple border
 * for an Unusual copy (#1971) and the mark of a Shiny one, the name, one strong number and a quiet line under it. The card links to the item's page.
 */
export function ShelfCard({
	item,
	value,
	credits = false,
	note,
	tag,
}: {
	item: MarketItem;
	/** The number the shelf is about: a price, "12 sold". */
	value: ReactNode;
	/** The value is in credits: the coin goes before it. */
	credits?: boolean;
	note?: ReactNode;
	/** A small label over the art. */
	tag?: ReactNode;
}) {
	return (
		<li className="w-36 shrink-0 snap-start max-[19rem]:w-60 sm:w-40">
			<Link
				className="item-frame group flex h-full flex-col bg-card p-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href={itemHref(item.id)}
				prefetch={false}
				{...itemFrame(item.quality, { unusual: item.unusual })}
			>
				<div className="relative flex aspect-[4/3] items-center justify-center">
					<ItemPicture className="p-1.5" item={item} nameBeside size={128} />
					<ShinyMark
						shiny={item.shiny}
						starClassName={tag ? "top-7" : undefined}
					/>
					{item.unusual ? (
						<span className="sr-only">{unusualLine(item.unusual)}</span>
					) : null}
					{tag ? <div className="absolute top-0 left-0">{tag}</div> : null}
				</div>
				<p
					className="wrap-anywhere line-clamp-2 pt-1 font-medium text-sm"
					title={shinyName(item.shiny, plainText(item.name))}
				>
					<ColouredText text={shownCopyName(item)} />
				</p>
				<QualityTag quality={item.quality} />
				{/* Level along the row, under one line of name or two. */}
				<p className="mt-auto flex items-center gap-1 pt-2 font-display font-extrabold text-lg uppercase tabular-nums leading-none">
					{credits ? <CreditsIcon className="size-4.5" /> : null}
					<span className="truncate">{value}</span>
					{credits ? <span className="sr-only"> credits</span> : null}
				</p>
				{note ? (
					<p className="line-clamp-2 pt-1 text-muted-foreground text-xs tabular-nums">
						{note}
					</p>
				) : null}
			</Link>
		</li>
	);
}
