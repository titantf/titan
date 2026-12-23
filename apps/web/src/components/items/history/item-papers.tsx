"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { ItemHistory, ItemState } from "@hype/contracts/item-history";
import { formatSerial } from "@hype/contracts/item-history-limits";
import { giftLead, type ItemGiftView } from "@hype/contracts/item-origin";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { HeadStage } from "@/components/bounty-heads/head-art";
import { HeadFacts } from "@/components/bounty-heads/head-facts";
import { headLabel } from "@/components/bounty-heads/head-text";
import { Num } from "@/components/core/num";
import { ViewerDate } from "@/components/core/viewer-date";
import { GiftGlyph } from "@/components/items/gift-badge";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { ItemSoundPlayer } from "@/components/items/preview/item-sound";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { RelativeTime } from "@/components/site/relative-time";

import { HistoryPlayerChip, QualityChip, qualityVar } from "./history-parts";

/** Where a copy is now: the chip, and the words before its holder. */
const STATES: Record<
	ItemState,
	{ chip: string; gone: boolean; label: string; lead: string }
> = {
	destroyed: {
		chip: "bg-destructive/10 text-destructive",
		gone: true,
		label: "Destroyed",
		lead: "Destroyed",
	},
	held: {
		chip: "bg-success/15 text-success",
		gone: false,
		label: "In an inventory",
		lead: "Held by",
	},
	listed: {
		chip: "bg-brand/20 text-brand-text",
		gone: false,
		label: "On the market",
		lead: "Listed by",
	},
	staked: {
		chip: "bg-tint-strong text-foreground",
		gone: false,
		label: "In a game",
		lead: "Staked by",
	},
	used: {
		chip: "bg-tint-strong text-muted-foreground",
		gone: true,
		label: "Used",
		lead: "Used",
	},
};

/** An absolute date. The server and the browser may sit in different time zones. */
export function DateText({ iso }: { iso: string }) {
	return <ViewerDate at={iso} />;
}

/** One number of the papers. `wide` text (a time like "6 years ago") wraps
 * at a smaller size on phones instead of being cut off. */
function Figure({
	label,
	children,
	wide = false,
}: {
	children: ReactNode;
	label: string;
	wide?: boolean;
}) {
	return (
		<div className="min-w-0 rounded-2xl bg-tint px-3 py-2.5 sm:px-4">
			<dd
				className={cn(
					"font-display font-extrabold uppercase tabular-nums leading-tight sm:text-3xl",
					wide ? "text-lg sm:truncate" : "truncate text-2xl"
				)}
			>
				{children}
			</dd>
			<dt className="text-muted-foreground text-xs">{label}</dt>
		</div>
	);
}

function StateLine({ history }: { history: ItemHistory }) {
	const { holder, kind, since } = history.state;
	const state = STATES[kind];
	return (
		<div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm">
			<span
				className={cn(
					"rounded-full px-2.5 py-0.5 font-semibold text-xs",
					state.chip
				)}
			>
				{state.label}
			</span>
			<span className="min-w-0">
				{state.lead}{" "}
				{!state.gone && holder ? (
					<>
						<HistoryPlayerChip player={holder} />{" "}
					</>
				) : null}
				{state.gone ? "on" : "since"} <DateText iso={since} />
				{state.gone ? ". This copy no longer exists." : null}
			</span>
			{kind === "listed" ? (
				<Link
					className="font-semibold text-brand-text hover:underline"
					href={`/market/${history.item.id}` as Route}
				>
					See the listings
				</Link>
			) : null}
		</div>
	);
}

/**
 * How this copy came to its owner (#1053): "Gifted by <player> · <date>",
 * "Giveaway prize · <date>", "Staff grant · <date>". A private giver and the
 * staff member of a grant are not named.
 */
function GiftLine({ gift }: { gift: ItemGiftView }) {
	const giver = gift.kind === "staff-grant" ? null : gift.giver;
	const player = giver ? { ...giver, private: false } : null;
	return (
		<div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm">
			<span className="inline-flex items-center gap-1 rounded-full bg-brand/20 px-2.5 py-0.5 font-semibold text-brand-text text-xs">
				<GiftGlyph />
				{giftLead(gift.kind)}
			</span>
			<span className="min-w-0">
				{player ? (
					<>
						{gift.kind === "gift" ? "Gifted by" : "from"}{" "}
						<HistoryPlayerChip player={player} /> ·{" "}
					</>
				) : null}
				<DateText iso={gift.at} />
			</span>
		</div>
	);
}

/**
 * The papers of one copy: its art on a wash of its quality colour, its
 * serial as the title, where it is now and its numbers.
 */
export function ItemPapers({ history }: { history: ItemHistory }) {
	const { item, serial, stats } = history;
	return (
		<section
			className="relative overflow-hidden rounded-3xl bg-card p-4 sm:p-7"
			style={qualityVar(item.quality)}
		>
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 bg-[radial-gradient(95%_130%_at_0%_0%,color-mix(in_srgb,var(--q)_30%,transparent),transparent_64%)]"
			/>
			<div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-7">
				<div
					className={cn(
						"item-frame flex shrink-0 items-center justify-center p-3",
						history.head ? "size-52 sm:size-60" : "size-28 sm:size-44"
					)}
					{...itemFrame(item.quality)}
				>
					{history.head ? (
						<HeadStage label={headLabel(history.head)} look={history.head} />
					) : (
						<ItemImg
							alt={plainText(item.name)}
							effect={{ fn: item.effect, type: item.type }}
							image={item.image}
							preview={false}
							priority
							quality={item.quality}
							size={176}
						/>
					)}
				</div>
				<div className="min-w-0 flex-1 space-y-3">
					<div>
						<p className="font-semibold text-muted-foreground text-xs uppercase tracking-wide">
							Item history
						</p>
						<h1 className="font-display font-extrabold text-[clamp(2.25rem,10vw,5.25rem)] uppercase tabular-nums leading-[0.9]">
							{formatSerial(serial)}
						</h1>
					</div>
					<div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
						<QualityChip quality={item.quality} />
						<span className="min-w-0 font-semibold text-lg leading-tight">
							<ColouredText text={item.name} />
						</span>
						{item.type ? (
							<span className="text-muted-foreground text-sm">
								{itemTypeName(item.type)}
							</span>
						) : null}
					</div>
					{history.head ? (
						<HeadFacts className="max-w-md" head={history.head} />
					) : null}
					<StateLine history={history} />
					{history.gift ? <GiftLine gift={history.gift} /> : null}
					<ItemSoundPlayer
						className="max-w-md"
						item={{ itemId: item.id, type: item.type }}
						name={plainText(item.name)}
						quality={item.quality}
					/>
				</div>
			</div>
			<dl className="relative mt-5 grid grid-cols-3 gap-2 sm:mt-7 sm:gap-3">
				<Figure label={stats.owners === 1 ? "Owner" : "Owners"}>
					<Num value={stats.owners} />
				</Figure>
				<Figure label={stats.events === 1 ? "Event" : "Events"}>
					<Num value={stats.events} />
				</Figure>
				<Figure label={stats.complete ? "Found" : "First seen"} wide>
					<RelativeTime date={stats.foundAt} withTitle />
				</Figure>
			</dl>
			{stats.complete ? null : (
				<p className="relative mt-3 max-w-prose text-muted-foreground text-sm">
					This copy is older than the item history. It was first seen on{" "}
					<DateText iso={stats.foundAt} />; what happened to it before that was
					not recorded.
				</p>
			)}
		</section>
	);
}
