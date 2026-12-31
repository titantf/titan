"use client";

import { shownName } from "@hype/contracts/colour-codes";
import type { ItemHistory, ItemState } from "@hype/contracts/item-history";
import { formatSerial } from "@hype/contracts/item-history-limits";
import { giftLead, type ItemGiftView } from "@hype/contracts/item-origin";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { PET_ITEM_TYPE } from "@hype/contracts/pets";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { HeadFacts } from "@/components/bounty-heads/head-facts";
import { headLabel } from "@/components/bounty-heads/head-text";
import { Num } from "@/components/core/num";
import { ViewerDate } from "@/components/core/viewer-date";
import { GiftGlyph } from "@/components/items/gift-badge";
import { WeaponStats } from "@/components/items/item-details";
import { itemFrame } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { LazyItemPreview } from "@/components/items/preview/lazy-item-preview";
import { shownItem } from "@/components/items/preview/preview-from";
import { useItemPreview } from "@/components/items/preview/use-item-preview";
import { QualityChip, qualityVar } from "@/components/items/quality-chip";
import { ColouredText, plainText } from "@/components/name-tags/coloured-text";
import { PetFacts } from "@/components/pets/pet-facts";
import { RelativeTime } from "@/components/site/relative-time";

import { HistoryPlayerChip, IN_SENTENCE } from "./history-parts";

// Few copies are a bounty head: its picture code loads with one.
const HeadStage = dynamic(() =>
	import("@/components/bounty-heads/head-art").then((m) => m.HeadStage)
);

// Only the owner of the copy has something to press.
const OwnCopyActions = dynamic(
	() => import("./own-copy-actions").then((m) => m.OwnCopyActions),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

// A kept weapon is the largest thing on its page: the server draws it with the
// page, so its picture does not wait for the scripts (#3116).
const WeaponPreview = dynamic(
	() =>
		import("@/components/items/preview/weapon-preview").then(
			(m) => m.WeaponPreview
		),
	{ loading: () => <div className="h-[var(--stage-h,18rem)] w-full" /> }
);

// The other previews, such as a chat bubble or a name tag, are in the first HTML
// too. Without a loading block this is no boundary of its own, so React does not
// send it later, hidden until the scripts have run (#1459).
const ItemPreview = dynamic(() =>
	import("@/components/items/preview/item-preview").then((m) => m.ItemPreview)
);

// Only a pet has a family (#2017).
const FamilyTree = dynamic(
	() => import("@/components/pets/family-tree").then((m) => m.FamilyTree),
	{ loading: () => null }
);

/** Where a copy is now: the chip, and the words before its holder. */
const STATES: Record<
	ItemState,
	{ chip: string; gone: boolean; label: string; lead: string }
> = {
	away: {
		chip: "bg-brand/20 text-brand-text",
		gone: false,
		label: "Away from home",
		lead: "Sent out by",
	},
	collected: {
		chip: "bg-brand/20 text-brand-text",
		gone: false,
		label: "In a collection book",
		lead: "In the book of",
	},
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
	// #843: a title between two holders.
	revoked: {
		chip: "bg-tint-strong text-muted-foreground",
		gone: true,
		label: "With nobody",
		lead: "Taken back",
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

/** One number of the papers. `wide` text (a time like "50 minutes ago") has
 * its own row on phones and a smaller size until the columns are wide. */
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
		<div
			className={cn(
				"min-w-0 rounded-2xl bg-tint px-3 py-2.5 sm:px-4",
				wide && "col-span-2 sm:col-span-1"
			)}
		>
			<dd
				className={cn(
					"font-display font-extrabold uppercase tabular-nums leading-tight",
					wide ? "text-xl lg:text-3xl" : "truncate text-2xl sm:text-3xl"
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
	const ending =
		kind === "revoked"
			? ". Nobody holds it now."
			: ". This copy no longer exists.";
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
						<HistoryPlayerChip className={IN_SENTENCE} player={holder} />{" "}
					</>
				) : null}
				{state.gone ? "on" : "since"} <DateText iso={since} />
				{state.gone ? ending : null}
			</span>
			{/* A present somebody wrapped has no item id: it would tell the item. */}
			{kind === "listed" && history.item.id ? (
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
						<HistoryPlayerChip className={IN_SENTENCE} player={player} /> ·{" "}
					</>
				) : null}
				<DateText iso={gift.at} />
			</span>
		</div>
	);
}

/** How the copy looks or sounds in game; nothing for a kind without a preview. */
function PapersPreview({
	details,
	preview: { item, kind },
}: {
	details: ItemHistory["details"];
	preview: ReturnType<typeof useItemPreview>;
}) {
	// A kind that is only known later comes in a boundary: without one, the whole
	// page would go while its code loads (#2081).
	const [known] = useState(kind !== "none");
	if (kind === "none") {
		return null;
	}
	if (kind === "weapon" && details) {
		return (
			<WeaponPreview
				className="max-w-md"
				known={details}
				name={plainText(item.name)}
				serial={item.serial}
			/>
		);
	}
	const Preview = known ? ItemPreview : LazyItemPreview;
	return <Preview className="max-w-md" item={item} />;
}

/**
 * The papers of one copy: its art on a wash of its quality colour, its
 * serial as the title, where it is now and its numbers.
 */
export function ItemPapers({ history }: { history: ItemHistory }) {
	const { item, serial, stats } = history;
	const { copyId } = history.state;
	// How it looks or sounds in game, as in the item popover (#1651).
	const { gone } = STATES[history.state.kind];
	const preview = useItemPreview(
		shownItem({ ...item, serial: gone ? null : serial })
	);
	return (
		<section
			className="relative overflow-hidden rounded-3xl bg-card p-4 sm:p-6"
			style={qualityVar(item.quality)}
		>
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 bg-[radial-gradient(95%_130%_at_0%_0%,color-mix(in_srgb,var(--q)_30%,transparent),transparent_64%)]"
			/>
			<div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-7">
				{history.head ? (
					<div
						className="item-frame flex size-52 shrink-0 items-center justify-center p-3 sm:size-60"
						{...itemFrame(item.quality)}
					>
						<HeadStage label={headLabel(history.head)} look={history.head} />
					</div>
				) : (
					<div className="size-28 shrink-0 sm:size-44">
						<ItemTile
							item={item}
							preview={false}
							priority
							size="fill"
							sizes="(min-width: 640px) 176px, 112px"
							tooltip={false}
						/>
					</div>
				)}
				<div className="min-w-0 flex-1 space-y-3">
					{/* The number is as wide as its column lets it be, on one line. */}
					<div className="@container">
						<p className="font-semibold text-muted-foreground text-xs uppercase tracking-wide">
							Item history
						</p>
						<h1 className="whitespace-nowrap font-display font-extrabold text-[clamp(1.75rem,13cqi,5.25rem)] uppercase tabular-nums leading-[0.9]">
							{formatSerial(serial)}
						</h1>
					</div>
					<div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
						<QualityChip quality={item.quality} />
						<span className="min-w-0 font-semibold text-lg leading-tight">
							<ColouredText text={shownName(item)} />
						</span>
						{item.type ? (
							<span className="text-muted-foreground text-sm">
								{itemTypeName(item.type)}
							</span>
						) : null}
					</div>
					<WeaponStats place="page" weapon={history.details?.weapon} />
					{history.head ? (
						<HeadFacts className="max-w-md" head={history.head} />
					) : null}
					{item.pet ? <PetFacts className="max-w-md" pet={item.pet} /> : null}
					<StateLine history={history} />
					{copyId && item.id ? (
						<OwnCopyActions copyId={copyId} itemId={item.id} />
					) : null}
					{history.gift ? <GiftLine gift={history.gift} /> : null}
					<PapersPreview details={history.details} preview={preview} />
				</div>
			</div>
			<dl className="relative mt-5 grid grid-cols-2 gap-2 sm:mt-7 sm:grid-cols-3 sm:gap-3">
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
			{item.type === PET_ITEM_TYPE ? (
				<div className="relative mt-5 empty:hidden sm:mt-7">
					<FamilyTree serial={serial} />
				</div>
			) : null}
		</section>
	);
}
