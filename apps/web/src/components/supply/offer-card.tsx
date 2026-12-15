"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { SupplyOffer } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";

import { CreditsIcon } from "@/components/core/currency-icon";
import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { fromBasic } from "@/components/items/preview/preview-from";
import { RelativeTime } from "@/components/site/relative-time";
import { formatNumber } from "@/lib/format";

import {
	deliveryLabel,
	linesLabel,
	priceLabel,
	stockPercent,
	utcLabel,
} from "./format";
import { TimeLeft } from "./time-left";

/**
 * The offer's goods in the first item's quality frame. `quiet` (sold out or
 * ended) fades the picture only: the words keep their full contrast.
 */
function OfferArt({
	offer,
	compact,
	priority,
	quiet,
}: {
	offer: SupplyOffer;
	compact: boolean;
	priority: boolean;
	quiet: boolean;
}) {
	const [main, ...rest] = offer.items;
	return (
		<div
			className={cn(
				"item-frame relative flex items-center justify-center bg-tint",
				compact ? "aspect-[4/3]" : "aspect-[16/10]"
			)}
			{...itemFrame(main?.quality)}
		>
			<ItemImg
				alt={plainText(main?.name) || offer.title}
				className={cn(compact ? "p-3" : "p-5", quiet && "opacity-50 grayscale")}
				image={main?.image}
				preview={main ? fromBasic(main) : false}
				priority={priority}
				quality={main?.quality}
				size={compact ? 128 : 192}
			/>
			{main && main.quantity > 1 ? (
				<span className="absolute top-2 left-2 rounded-full bg-background px-2 py-0.5 font-semibold text-xs tabular-nums">
					× {main.quantity}
				</span>
			) : null}
			{rest.length > 0 ? (
				<ul className="absolute right-2 bottom-2 flex gap-1">
					{rest.slice(0, 3).map((line) => (
						<li
							className="item-frame flex size-9 items-center justify-center bg-background"
							key={line.id}
							title={`${line.quantity} × ${plainText(line.name)}`}
							{...itemFrame(line.quality)}
						>
							<ItemImg
								alt={`${line.quantity} × ${plainText(line.name)}`}
								className="p-1"
								iconClassName="size-4"
								image={line.image}
								preview={fromBasic(line)}
								quality={line.quality}
								size={36}
							/>
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}

/** "37 of 100 left" as words and as a filled bar. */
function StockBar({ stock }: { stock: NonNullable<SupplyOffer["stock"]> }) {
	const low = stock.remaining > 0 && stock.remaining * 10 <= stock.total;
	return (
		<div className="space-y-1">
			<p className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
				<span className="font-medium tabular-nums">
					{stock.remaining > 0
						? `${formatNumber(stock.remaining)} of ${formatNumber(stock.total)} left`
						: `All ${formatNumber(stock.total)} sold`}
				</span>
				{low ? <span className="text-warning text-xs">Almost gone</span> : null}
			</p>
			<div
				aria-hidden
				className="h-2 overflow-hidden rounded-full bg-tint-strong"
			>
				<div
					className={cn("h-full rounded-full", low ? "bg-warning" : "bg-brand")}
					style={{ width: `${stockPercent(stock)}%` }}
				/>
			</div>
		</div>
	);
}

/** The one line that says when: opens, ends, sold out or ended. */
function WindowLine({
	offer,
	serverNow,
	onExpire,
}: {
	offer: SupplyOffer;
	serverNow: string;
	onExpire?: () => void;
}) {
	if (offer.state === "scheduled") {
		return (
			<p className="text-sm">
				Opens in{" "}
				<TimeLeft
					className="font-medium"
					doneLabel="a moment"
					onDone={onExpire}
					serverNow={serverNow}
					to={offer.startsAt}
				/>
			</p>
		);
	}
	if (offer.state === "sold_out") {
		return (
			<p className="text-muted-foreground text-sm">
				{offer.soldOutAt ? (
					<RelativeTime date={offer.soldOutAt} prefix="Sold out" withTitle />
				) : (
					"Sold out"
				)}
			</p>
		);
	}
	if (offer.state === "ended") {
		return (
			<p className="text-muted-foreground text-sm">
				{offer.endsAt ? (
					<RelativeTime date={offer.endsAt} prefix="Ended" withTitle />
				) : (
					"Ended"
				)}
			</p>
		);
	}
	if (!offer.endsAt) {
		return null;
	}
	return (
		<p className="text-sm">
			Ends in{" "}
			<TimeLeft
				className="font-medium"
				doneLabel="a moment"
				onDone={onExpire}
				serverNow={serverNow}
				to={offer.endsAt}
			/>
			<span className="sr-only"> ({utcLabel(offer.endsAt)})</span>
		</p>
	);
}

const STATE_CHIP: Partial<Record<SupplyOffer["state"], string>> = {
	ended: "Ended",
	scheduled: "Scheduled",
	sold_out: "Sold out",
};

/** Tags (only here, state, quality), the title, the pitch and the lines. */
function OfferHeading({
	offer,
	compact,
	quiet,
}: {
	offer: SupplyOffer;
	compact: boolean;
	quiet: boolean;
}) {
	const chip = STATE_CHIP[offer.state];
	const [main] = offer.items;
	return (
		<div className="space-y-1.5">
			<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
				{offer.exclusive ? (
					<span className="rounded-full bg-brand px-2 py-0.5 font-semibold text-brand-foreground text-xs">
						Only here
					</span>
				) : null}
				{chip ? (
					<span className="rounded-full bg-tint-strong px-2 py-0.5 font-medium text-xs">
						{chip}
					</span>
				) : null}
				{main ? <QualityTag quality={main.quality} /> : null}
			</div>
			<h3
				className={cn(
					"text-balance font-display font-extrabold uppercase leading-none",
					compact ? "text-lg" : "text-2xl",
					quiet && "text-muted-foreground"
				)}
			>
				{offer.title}
			</h3>
			{offer.pitch && !compact ? (
				<p className="text-muted-foreground text-sm">{offer.pitch}</p>
			) : null}
			{offer.items.length > 1 || (main && main.quantity > 1) ? (
				<p className="text-muted-foreground text-xs">
					{linesLabel(offer.items)}
				</p>
			) : null}
		</div>
	);
}

/**
 * One supply offer. Large on the Supply Store's Exclusives shelf; `compact`
 * on the standing shelf and on the Marketplace. Sold out and ended offers
 * stay readable but quiet, without a button.
 */
export function OfferCard({
	offer,
	serverNow,
	onOrder,
	onExpire,
	compact = false,
	priority = false,
}: {
	offer: SupplyOffer;
	/** `now` of the response that carried the offer. */
	serverNow: string;
	onOrder: (offer: SupplyOffer) => void;
	/** A countdown on the card reached zero: refetch. */
	onExpire?: () => void;
	compact?: boolean;
	/** First-row card: load its art eagerly. */
	priority?: boolean;
}) {
	const live = offer.state === "live";
	const quiet = offer.state === "sold_out" || offer.state === "ended";
	const atLimit =
		offer.perPlayerLimit !== null && offer.bought >= offer.perPlayerLimit;
	return (
		<article className="flex flex-col gap-3 rounded-xl bg-card p-3">
			<OfferArt
				compact={compact}
				offer={offer}
				priority={priority}
				quiet={quiet}
			/>
			<OfferHeading compact={compact} offer={offer} quiet={quiet} />
			{offer.stock ? <StockBar stock={offer.stock} /> : null}
			<div className="space-y-1">
				<WindowLine offer={offer} onExpire={onExpire} serverNow={serverNow} />
				{quiet ? null : (
					<p className="text-muted-foreground text-sm">
						{deliveryLabel(offer.deliveryHours)}
					</p>
				)}
				{offer.perPlayerLimit !== null && !quiet ? (
					<p className="text-muted-foreground text-sm">
						{offer.perPlayerLimit} per player
						{offer.bought > 0 ? `, you hold ${offer.bought}` : ""}
					</p>
				) : null}
			</div>
			<div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-2 pt-1">
				<p
					className={cn(
						"flex items-center gap-1.5 font-display font-extrabold tabular-nums leading-none",
						compact ? "text-xl" : "text-3xl",
						quiet && "text-muted-foreground"
					)}
				>
					{offer.currency === "credits" ? (
						<CreditsIcon className={compact ? "size-5" : "size-7"} />
					) : null}
					{priceLabel(offer.currency, offer.price)}
					{offer.currency === "credits" ? (
						<span className="sr-only"> credits</span>
					) : null}
				</p>
				{live ? (
					<Button disabled={atLimit} onClick={() => onOrder(offer)}>
						{atLimit ? "Limit reached" : "Order"}
					</Button>
				) : null}
			</div>
		</article>
	);
}
