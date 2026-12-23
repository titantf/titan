"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { SupplyOffer, SupplyPage } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { NAME_WRAP } from "@/components/items/item-name";
import { fromBasic } from "@/components/items/preview/preview-from";
import { atLimit, linesLabel } from "@/components/supply/format";
import { StockBar } from "@/components/supply/offer-card";
import { SectionTitle } from "@/components/supply/section-title";
import { TimeLeft } from "@/components/supply/time-left";

import { SWIPE_ROW } from "./deals-shelf";
import { artRounding } from "./front-tile";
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
				"shop-tile flex min-w-0 overflow-hidden rounded-xl bg-card",
				className
			)}
		>
			<div
				className="shop-art relative flex min-h-44 w-29 shrink-0 items-center justify-center overflow-hidden p-3 md:w-33 lg:w-44"
				{...itemFrame(main?.quality)}
			>
				<ItemImg
					alt={plainText(main?.name) || offer.title}
					className={cn(
						"max-h-36",
						artRounding(main?.type ?? ""),
						offer.state === "sold_out" && "opacity-50 grayscale"
					)}
					image={main?.image}
					preview={main ? fromBasic(main) : false}
					quality={main?.quality}
					size={152}
				/>
				{/* An offer of several items says it per item in the order window. */}
				{main && rest.length === 0 ? <OwnedBadge itemId={main.id} /> : null}
			</div>
			<div className="flex min-w-0 flex-1 flex-col gap-1 p-3 lg:px-4">
				{main ? <QualityTag quality={main.quality} /> : null}
				<h3
					className={cn(NAME_WRAP, "line-clamp-2 font-medium")}
					title={offer.title}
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
							className="font-display font-extrabold text-xl leading-none"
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
		<section aria-labelledby="shop-drop" className="space-y-3">
			<div className="flex items-end justify-between gap-3">
				<SectionTitle id="shop-drop" title="Daily drop" />
				<Link
					className="inline-flex items-center gap-1 font-medium text-brand-text text-sm hover:underline max-md:min-h-11"
					href="/supply"
				>
					Supply Store
					<ArrowRightIcon aria-hidden className="size-3.5" />
				</Link>
			</div>
			<div className="md:grid md:grid-cols-2 md:gap-3">
				<div className={SWIPE_ROW}>
					{offers.map((offer) => (
						<DropTile
							className={cn(
								"shrink-0 snap-start md:w-auto",
								offers.length === 1 ? "w-full" : "w-75"
							)}
							key={offer.id}
							offer={offer}
							onExpire={onExpire}
							onOrder={onOrder}
							serverNow={page.now}
						/>
					))}
				</div>
			</div>
		</section>
	);
}
