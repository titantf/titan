"use client";

import type { SupplyOffer, SupplyPage } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { QualityTag } from "@/components/items/item-image";
import { NAME_WRAP } from "@/components/items/item-name";
import { ItemPicture } from "@/components/items/item-picture";
import { noPicture } from "@/components/items/no-picture";
import { Shelf } from "@/components/site/shelf";
import { atLimit, linesLabel } from "@/components/supply/format";
import { StockBar } from "@/components/supply/offer-card";
import { TimeLeft } from "@/components/supply/time-left";

import { artRounding } from "./front-tile";
import { shopArt } from "./shop-art";
import { OwnedBadge } from "./tile-parts";

/** The tile's button, or why there is none. */
function DropAction({
	offer,
	serverNow,
	onExpire,
	onOrder,
}: {
	offer: SupplyOffer;
	serverNow: string;
	onExpire: () => void;
	onOrder: (offer: SupplyOffer) => void;
}) {
	if (offer.state === "live") {
		const limited = atLimit(offer);
		return (
			<Button
				aria-label={limited ? undefined : `Order ${offer.title}`}
				className="max-md:h-11"
				disabled={limited}
				onClick={() => onOrder(offer)}
			>
				{limited ? "Limit reached" : "Order"}
			</Button>
		);
	}
	return (
		<span className="rounded-full bg-tint-strong px-2 py-0.5 font-medium text-xs">
			{offer.state === "scheduled" ? (
				<>
					Opens in{" "}
					<TimeLeft
						doneLabel="a moment"
						key={offer.startsAt}
						onDone={onExpire}
						serverNow={serverNow}
						to={offer.startsAt}
					/>
				</>
			) : (
				"Sold out"
			)}
		</span>
	);
}

/** One offer of the drop: the picture left, its words right. */
function DropTile({
	offer,
	className,
	...action
}: {
	offer: SupplyOffer;
	serverNow: string;
	onExpire: () => void;
	onOrder: (offer: SupplyOffer) => void;
	className?: string;
}) {
	const [main, ...rest] = offer.items;
	return (
		<article
			className={cn(
				"shop-tile @container flex min-w-0 overflow-hidden rounded-xl bg-card",
				className
			)}
		>
			<div
				className="shop-art relative flex min-h-44 @md:w-48 @xs:w-33 w-29 shrink-0 items-center justify-center overflow-hidden p-3"
				{...shopArt(main?.quality)}
			>
				{main ? (
					<ItemPicture
						className={cn(
							"@md:max-h-44 max-h-36",
							artRounding(main.type),
							offer.state === "sold_out" && "opacity-50 grayscale"
						)}
						item={main}
						size={176}
					/>
				) : (
					noPicture({
						alt: offer.title,
						className: "@md:max-h-44 max-h-36",
						size: 176,
					})
				)}
				{/* An offer of several items says it per item in the order window. */}
				{main && rest.length === 0 ? <OwnedBadge itemId={main.id} /> : null}
			</div>
			<div className="flex min-w-0 flex-1 flex-col gap-1 p-3 lg:px-4">
				{main ? <QualityTag quality={main.quality} /> : null}
				<h3
					className={cn(
						NAME_WRAP,
						"@md:font-display @md:font-extrabold font-medium @md:text-2xl @md:uppercase @md:leading-none"
					)}
				>
					{offer.title}
				</h3>
				{rest.length > 0 || (main && main.quantity > 1) ? (
					<p className="line-clamp-1 text-muted-foreground text-xs">
						{linesLabel(offer.items)}
					</p>
				) : null}
				<div className="mt-auto space-y-3 pt-1">
					{offer.stock ? <StockBar stock={offer.stock} /> : null}
					<div className="flex flex-wrap items-center justify-between gap-2">
						<CurrencyAmount
							amount={offer.price}
							className="font-display font-extrabold @md:text-3xl text-xl leading-none"
							currency={offer.currency}
						/>
						<DropAction offer={offer} {...action} />
					</div>
				</div>
			</div>
		</article>
	);
}

/**
 * Today's picks of the Supply Store's daily drop (#939): the same offers,
 * stock and order window. Sold out ones come last (`splitDaily`).
 */
export function DropShelf({
	offers,
	page,
	onExpire,
	onOrder,
}: {
	offers: SupplyOffer[];
	page: Pick<SupplyPage, "now">;
	/** An offer opened: ask the server what is on sale now. */
	onExpire: () => void;
	onOrder: (offer: SupplyOffer) => void;
}) {
	return (
		<Shelf
			columns="@2xl:grid-cols-2"
			id="shop-drop"
			link={{ href: "/supply", label: "Supply Store" }}
			title="Daily drop"
		>
			{offers.map((offer) => (
				<DropTile
					className={cn(
						"@2xl:w-auto shrink-0 snap-start",
						// Two fill a row that is wider than both.
						offers.length === 1 ? "w-full" : "w-75 grow"
					)}
					key={offer.id}
					offer={offer}
					onExpire={onExpire}
					onOrder={onOrder}
					serverNow={page.now}
				/>
			))}
		</Shelf>
	);
}
