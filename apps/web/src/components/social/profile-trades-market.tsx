"use client";

// The Market half of a profile's Trades tab (#1374): the player's items for
// sale as Market cards (the art in its quality frame, the price, when it was
// listed; each card opens the item's page with its listings) and their latest
// Market trades as item lines, sold or bought.

import { plainText } from "@hype/contracts/colour-codes";
import type { Listing } from "@hype/contracts/market";
import type { ProfileTrade } from "@hype/contracts/profile-trades";
import { shinyName } from "@hype/contracts/shiny";
import { unusualLine } from "@hype/contracts/unusual-effects";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useId } from "react";

import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { itemFrame, QualityTag } from "@/components/items/item-image";
import { ItemPicture } from "@/components/items/item-picture";
import { ItemTile } from "@/components/items/item-tile";
import { ShinyMark } from "@/components/items/shiny-mark";
import { TradeTag } from "@/components/market/browse/market-card";
import type { MarketItem } from "@/components/market/types";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { RelativeTime } from "@/components/site/relative-time";
import { formatCredits } from "@/lib/format";

/** An item's Market page, where its listings are; the Market without one. */
const itemPage = (item: MarketItem | null) =>
	(item ? `/market/${item.id}` : "/market") as Route;

/** One part of the tab: a title with its count, an action, then the rows. */
export function TradesSection({
	action,
	children,
	count,
	note,
	title,
}: {
	action?: ReactNode;
	children: ReactNode;
	/** Shown beside the title ("12+"). */
	count?: string;
	/** One quiet line under the title. */
	note?: string;
	title: string;
}) {
	const id = useId();
	return (
		<section aria-labelledby={id} className="space-y-3">
			<header className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
				<div className="min-w-0 space-y-1">
					<h3
						className="flex items-baseline gap-2 font-display font-extrabold text-xl uppercase leading-none"
						id={id}
					>
						{title}
						{count ? (
							<span className="font-sans font-semibold text-muted-foreground text-sm normal-case tabular-nums">
								{count}
							</span>
						) : null}
					</h3>
					{note ? (
						<p className="text-muted-foreground text-sm">{note}</p>
					) : null}
				</div>
				{action}
			</header>
			{children}
		</section>
	);
}

/** What a listing asks: credits, items, or items with credits on top. */
function AskedPrice({ listing }: { listing: Listing }) {
	if (listing.stopped) {
		return <span className="truncate">Not for sale</span>;
	}
	if (listing.forItems) {
		return (
			<span className="truncate">
				{listing.price > 0 ? (
					<>
						Items + <Credits cents={listing.price} />
					</>
				) : (
					"For items"
				)}
			</span>
		);
	}
	return (
		<>
			<CreditsIcon className="size-5 scale-100" />
			<span className="truncate">{formatCredits(listing.price)}</span>
			<span className="sr-only"> credits</span>
		</>
	);
}

/** One item for sale, as the Market grid shows items. */
function ListingCard({ listing }: { listing: Listing }) {
	const { item } = listing;
	const name = item
		? shinyName(item.shiny, plainText(item.name))
		: "Unknown item";
	return (
		<Link
			aria-label={[
				name,
				item?.unusual ? unusualLine(item.unusual) : null,
				listing.stopped ? "not for sale any more" : "for sale",
			]
				.filter(Boolean)
				.join(", ")}
			className="item-frame group flex h-full flex-col bg-card p-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
			href={itemPage(item)}
			prefetch={false}
			{...itemFrame(item?.quality, { unusual: item?.unusual })}
		>
			<div className="relative flex aspect-[4/3] items-center justify-center">
				<ItemPicture
					className="p-2"
					item={item ?? { name }}
					preview={item !== null}
					size={160}
				/>
				<ShinyMark
					shiny={item?.shiny}
					starClassName={listing.forItems ? "top-7" : undefined}
				/>
				{listing.forItems ? (
					<TradeTag className="absolute top-0 left-0" />
				) : null}
				{listing.serial ? (
					<span className="absolute top-0 right-0 inline-flex h-5 items-center rounded-full bg-background/85 px-1.5 font-medium text-[11px] tabular-nums">
						#{listing.serial}
					</span>
				) : null}
			</div>
			<div className="min-w-0 space-y-0.5 pt-1">
				<p className="truncate font-medium text-sm" title={name}>
					{item ? (
						<ColouredText text={shinyName(item.shiny, item.name)} />
					) : (
						"Unknown item"
					)}
				</p>
				{item ? <QualityTag quality={item.quality} /> : null}
			</div>
			<div className="mt-auto pt-3">
				<p className="flex items-center gap-1.5 font-display font-extrabold text-xl uppercase tabular-nums leading-none">
					<AskedPrice listing={listing} />
				</p>
				<p className="pt-1 text-muted-foreground text-xs">
					{listing.stopped ?? (
						<RelativeTime date={listing.createdAt} prefix="Listed" />
					)}
				</p>
			</div>
		</Link>
	);
}

/** The player's items for sale on the Market, newest first. */
export function ForSale({
	listings,
	more,
	own,
}: {
	listings: readonly Listing[];
	/** The player has more listings than these. */
	more: boolean;
	own: boolean;
}) {
	return (
		<TradesSection
			action={
				own ? (
					<Link
						className="font-medium text-sm underline underline-offset-2"
						href={"/market/mine"}
						prefetch={false}
					>
						Manage your listings
					</Link>
				) : null
			}
			count={more ? `${listings.length}+` : String(listings.length)}
			note={
				more
					? "The newest listings. Each one opens the item's Market page."
					: "Each one opens the item's Market page."
			}
			title="For sale on the Market"
		>
			<ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
				{listings.map((listing) => (
					<li key={listing.id}>
						<ListingCard listing={listing} />
					</li>
				))}
			</ul>
		</TradesSection>
	);
}

/** What a trade was worth: credits, or "For items" for an item trade. */
function tradeValue(trade: ProfileTrade): ReactNode {
	if (trade.forItems || trade.price <= 0) {
		return "For items";
	}
	return <Credits cents={trade.price} />;
}

function SideChip({ trade }: { trade: ProfileTrade }) {
	const sold = trade.side === "sold";
	return (
		<span
			className={cn(
				"inline-flex h-5 items-center rounded-full px-2 font-semibold text-[11px]",
				sold ? "bg-success/15 text-success" : "bg-brand/15 text-brand-text"
			)}
		>
			{sold ? "Sold" : "Bought"}
		</span>
	);
}

/** One finished trade: the item, sold or bought, for what and when. */
function TradeLine({ trade }: { trade: ProfileTrade }) {
	const { item } = trade;
	return (
		<li className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-tint">
			<Link
				className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href={itemPage(item)}
				prefetch={false}
			>
				<ItemTile
					beside="name and quality"
					item={item}
					size={44}
					tooltip={false}
				/>
				<span className="min-w-0">
					<span className="line-clamp-2 font-medium text-sm">
						{item ? (
							<ColouredText text={shinyName(item.shiny, item.name)} />
						) : (
							"Unknown item"
						)}
					</span>
					{item ? <QualityTag quality={item.quality} /> : null}
				</span>
			</Link>
			<div className="flex shrink-0 flex-col items-end gap-1 text-right">
				<p className="font-semibold text-sm tabular-nums">
					{tradeValue(trade)}
				</p>
				<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
					<SideChip trade={trade} />
					<RelativeTime date={trade.soldAt} withTitle />
				</p>
			</div>
		</li>
	);
}

/** The player's latest Market trades, sales and purchases together. */
export function RecentTrades({ trades }: { trades: readonly ProfileTrade[] }) {
	return (
		<TradesSection
			note="Sales and purchases on the Market, newest first."
			title="Recent Market trades"
		>
			<div className="@container rounded-xl bg-card p-1.5">
				<ul className="grid @2xl:grid-cols-2 gap-x-2">
					{trades.map((trade) => (
						<TradeLine key={trade.id} trade={trade} />
					))}
				</ul>
			</div>
		</TradesSection>
	);
}
