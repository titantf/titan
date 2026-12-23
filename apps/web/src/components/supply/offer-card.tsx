"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { SupplyOffer } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";

import { OwnedChip } from "@/components/commerce/owned-count";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { NAME_WRAP } from "@/components/items/item-name";
import { fromBasic } from "@/components/items/preview/preview-from";
import { NewMark } from "@/components/site/new-mark";
import { RelativeTime } from "@/components/site/relative-time";
import { formatNumber } from "@/lib/format";

import {
	arrivalAt,
	atLimit,
	deliveryLabel,
	limitLine,
	linesLabel,
	nextUtcMidnight,
	percentOff,
	stockPercent,
} from "./format";
import { useMomentLabels } from "./moment-label";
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
			{/* An offer of several items says it per item in the order window. */}
			{main && rest.length === 0 ? (
				<OwnedChip className="absolute bottom-2 left-2" itemId={main.id} />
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
export function StockBar({
	stock,
}: {
	stock: NonNullable<SupplyOffer["stock"]>;
}) {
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
	const { moment } = useMomentLabels();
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
			<span className="sr-only"> ({moment(offer.endsAt)})</span>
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
	isNew,
	quiet,
}: {
	offer: SupplyOffer;
	compact: boolean;
	isNew: boolean;
	quiet: boolean;
}) {
	const chip = STATE_CHIP[offer.state];
	const [main] = offer.items;
	return (
		<div className="space-y-1.5">
			<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
				{isNew ? <NewMark /> : null}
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
			{/* A long player-chosen name ("Name Tag: SLAAAA…") breaks inside the
			    word and stops at two lines; the order dialog shows it whole. */}
			<h3
				className={cn(
					NAME_WRAP,
					"line-clamp-2 text-balance font-display font-extrabold uppercase leading-[1.05]",
					compact ? "text-lg" : "text-2xl",
					quiet && "text-muted-foreground"
				)}
				title={offer.title}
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
 * "1 per player", or "2 per player a day, resets at 00:00 UTC". When a daily
 * limit is reached, the time until it starts over, ticking.
 */
function LimitLine({
	offer,
	serverNow,
	reached,
	onExpire,
}: {
	offer: SupplyOffer;
	serverNow: string;
	reached: boolean;
	onExpire?: () => void;
}) {
	const line = limitLine(offer);
	if (line === null) {
		return null;
	}
	const reset = nextUtcMidnight(serverNow);
	return (
		<p className="text-muted-foreground text-sm">
			{line}
			{reached && offer.limitPeriod === "day" ? (
				<>
					. Order again in{" "}
					<TimeLeft
						className="font-medium text-foreground"
						doneLabel="a moment"
						key={reset}
						onDone={onExpire}
						serverNow={serverNow}
						to={reset}
					/>
				</>
			) : null}
		</p>
	);
}

/** "Arrives in 3 days, Sun, Mar 7": for an order placed now. */
function DeliveryLine({
	offer,
	serverNow,
}: {
	offer: SupplyOffer;
	serverNow: string;
}) {
	const { day, moment } = useMomentLabels();
	const arrival = arrivalAt(serverNow, offer.deliveryHours);
	return (
		<p className="text-muted-foreground text-sm">
			{deliveryLabel(offer.deliveryHours)},{" "}
			<time dateTime={arrival} title={moment(arrival)}>
				{day(arrival)}
			</time>
		</p>
	);
}

/** The price; a daily deal also shows the shop price struck through. */
function PriceTag({
	offer,
	compact,
	quiet,
}: {
	offer: SupplyOffer;
	compact: boolean;
	quiet: boolean;
}) {
	const off = percentOff(offer.price, offer.compareAtPrice);
	const was = off === null ? null : offer.compareAtPrice;
	return (
		<div className="space-y-1">
			{was === null ? null : (
				<p className="flex items-center gap-2 text-sm tabular-nums">
					<s className="text-muted-foreground">
						<span className="sr-only">Shop price </span>
						<CurrencyAmount
							amount={was}
							className="line-through"
							currency={offer.currency}
						/>
					</s>
					<span className="rounded-full bg-success/15 px-1.5 py-0.5 font-semibold text-success text-xs">
						<span aria-hidden>-{off}%</span>
						<span className="sr-only">{off}% off</span>
					</span>
				</p>
			)}
			<p
				className={cn(
					"flex items-center gap-1.5 font-display font-extrabold tabular-nums leading-none",
					compact ? "text-xl" : "text-3xl",
					quiet && "text-muted-foreground"
				)}
			>
				{was === null ? null : <span className="sr-only">Now </span>}
				<CurrencyAmount amount={offer.price} currency={offer.currency} />
			</p>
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
	isNew = false,
	priority = false,
}: {
	offer: SupplyOffer;
	/** `now` of the response that carried the offer. */
	serverNow: string;
	onOrder: (offer: SupplyOffer) => void;
	/** A countdown on the card reached zero: refetch. */
	onExpire?: () => void;
	compact?: boolean;
	/** It opened or was restocked since the player's last visit (#1559). */
	isNew?: boolean;
	/** First-row card: load its art eagerly. */
	priority?: boolean;
}) {
	const live = offer.state === "live";
	const quiet = offer.state === "sold_out" || offer.state === "ended";
	const limited = atLimit(offer);
	let action = "Order";
	if (limited) {
		// The limit line says when a daily limit starts over; a small card
		// keeps the button short enough for two cards to a row on a phone.
		action =
			offer.limitPeriod === "day" && !compact
				? "Limit reached today"
				: "Limit reached";
	}
	return (
		<article className="flex flex-col gap-3 rounded-xl bg-card p-3">
			<OfferArt
				compact={compact}
				offer={offer}
				priority={priority}
				quiet={quiet}
			/>
			<OfferHeading
				compact={compact}
				isNew={isNew}
				offer={offer}
				quiet={quiet}
			/>
			{offer.stock ? <StockBar stock={offer.stock} /> : null}
			<div className="space-y-1">
				<WindowLine offer={offer} onExpire={onExpire} serverNow={serverNow} />
				{quiet ? null : <DeliveryLine offer={offer} serverNow={serverNow} />}
				<LimitLine
					offer={offer}
					onExpire={onExpire}
					reached={live && limited}
					serverNow={serverNow}
				/>
			</div>
			<div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-2 pt-1">
				<PriceTag compact={compact} offer={offer} quiet={quiet} />
				{live ? (
					<Button disabled={limited} onClick={() => onOrder(offer)}>
						{action}
					</Button>
				) : null}
			</div>
		</article>
	);
}
