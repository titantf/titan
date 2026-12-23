"use client";

import type { UnusualEffectView } from "@hype/contracts/unusual-effects";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftRightIcon, PencilIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Num } from "@/components/core/num";
import { QualityTag } from "@/components/items/item-image";
import { UnusualPill } from "@/components/items/unusual-mark";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { formatCredits } from "@/lib/format";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import type { PriceComparison, WantedProgress } from "./browse/price-words";
import { ItemImage, ItemTooltip } from "./item-tile";
import type { Listing, MarketItem } from "./types";

/**
 * A listing as the row reads it: the API's `Listing`. The fields that came
 * with item-for-item listings are optional here, so a row also draws a
 * listing from an older response.
 */
export type ListingRowData = Omit<
	Listing,
	"attributes" | "forItems" | "viewerCanFulfil" | "wants"
> &
	Partial<
		Pick<Listing, "attributes" | "forItems" | "viewerCanFulfil" | "wants">
	>;

/** Who is looking: null when signed out. */
export interface ListingViewer {
	/** Spendable credits, in cents. */
	credits: number;
	userId: string;
}

export type ListingHandler = (listing: ListingRowData) => void;
type Wants = NonNullable<ListingRowData["wants"]>;

/** The price cell of a listing that asks for items: only the credits on top. */
export const priceOnTop = (price: number): string =>
	price > 0 ? `Items + ${formatCredits(price)}` : "For items";

/** Why the viewer cannot close the deal, in one line. Null when they can. */
export function blockedReason(
	listing: ListingRowData,
	viewer: ListingViewer,
	forItems: boolean
): string | null {
	if (viewer.credits < listing.price) {
		return `You need ${formatCredits(listing.price - viewer.credits)} more credits.`;
	}
	if (forItems && listing.viewerCanFulfil === false) {
		return "You do not own everything this seller asks for.";
	}
	return null;
}

/** The item at the start of a row: tile, name and quality, linked to its page. */
export function RowItem({
	item,
	href,
}: {
	item: MarketItem | null;
	href: Route;
}) {
	return (
		<Link
			className="flex min-w-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-56 sm:shrink-0"
			href={href}
			prefetch={false}
		>
			<ItemImage className="size-11 shrink-0" item={item} />
			<span className="min-w-0">
				<span className="block truncate font-medium text-sm">
					{item ? <ColouredText text={item.name} /> : "Unknown item"}
				</span>
				{item ? <QualityTag quality={item.quality} /> : null}
			</span>
		</Link>
	);
}

/** What this copy carries beyond its catalogue item. Nothing for a plain copy. */
export function RowAttributes({
	stack,
	serial,
	unusual,
}: {
	/** "Stack of 3". */
	stack: string | null;
	/** Copy number from the old site. */
	serial: string | null | undefined;
	/** The effect of an Unusual title (#1449). */
	unusual?: UnusualEffectView | null;
}) {
	if (!(stack || serial || unusual)) {
		return null;
	}
	return (
		<p className="flex flex-wrap gap-1.5 text-xs">
			{unusual ? <UnusualPill unusual={unusual} /> : null}
			{stack ? (
				<span className="rounded-md bg-tint-strong px-1.5 py-0.5 font-medium">
					{stack}
				</span>
			) : null}
			{serial ? (
				<span className="rounded-md bg-tint px-1.5 py-0.5 text-muted-foreground tabular-nums">
					Copy #{serial}
				</span>
			) : null}
		</p>
	);
}

function WantTile({ want }: { want: Wants[number] }) {
	const many = want.quantity > 1;
	return (
		<li className="relative">
			<ItemTooltip
				extra={
					many ? (
						<p className="text-xs">
							<Num value={want.quantity} /> wanted
						</p>
					) : null
				}
				item={want.item}
			>
				<ItemImage className="size-10" item={want.item} />
			</ItemTooltip>
			{many ? (
				<span
					aria-hidden="true"
					className="absolute -right-1 -bottom-1 rounded-md bg-foreground px-1 font-semibold text-[11px] text-background tabular-nums"
				>
					×<Num value={want.quantity} />
				</span>
			) : null}
			<span className="sr-only">
				<Num value={want.quantity} /> × {want.item.quality}{" "}
				<ColouredText text={want.item.name} />
			</span>
		</li>
	);
}

/**
 * What the seller asks for, as small tiles in their quality frames, with how
 * much of it the viewer owns ("You have 2 of 3"). Nothing for a credit listing.
 */
export function RowWants({
	wants,
	progress,
}: {
	wants: Wants;
	/** Null when signed out or on the viewer's own listing. */
	progress: WantedProgress | null;
}) {
	if (wants.length === 0) {
		return null;
	}
	const complete = progress ? progress.owned >= progress.needed : false;
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
			<span className="text-muted-foreground text-xs">Wants</span>
			<ul aria-label="Wanted items" className="flex flex-wrap gap-1.5">
				{wants.map((want) => (
					<WantTile key={want.item.id} want={want} />
				))}
			</ul>
			{progress ? (
				<span
					className={cn(
						"text-xs",
						complete ? "font-medium text-success" : "text-muted-foreground"
					)}
				>
					{progress.label}
				</span>
			) : null}
		</div>
	);
}

/** The price and how it compares with the lowest listing of the item. */
export function RowPrice({
	price,
	compare,
}: {
	/** "$4.50", "For items", "Items + $1.00". */
	price: string;
	compare: PriceComparison | null;
}) {
	// The coin goes before the credit part, when there is one.
	const at = price.indexOf("$");
	return (
		<div className="sm:text-right">
			<p className="flex items-center gap-1 font-semibold text-base tabular-nums leading-tight sm:justify-end">
				{at < 0 ? (
					price
				) : (
					<>
						{price.slice(0, at)}
						<CreditsIcon className="size-4" />
						{price.slice(at)}
					</>
				)}
			</p>
			{compare ? (
				<p
					className={cn(
						"text-xs tabular-nums",
						compare.kind === "lowest"
							? "font-medium text-success"
							: "text-muted-foreground"
					)}
				>
					{compare.label}
				</p>
			) : null}
		</div>
	);
}

/** The viewer's own listing: Change price (when the caller has it) and Remove. */
export function OwnActions({
	listing,
	label,
	forItems,
	pending,
	onChangePrice,
	onRemove,
}: {
	listing: ListingRowData;
	/** "Rare Cool Hat", for the confirmation. */
	label: string;
	forItems: boolean;
	pending: boolean;
	onChangePrice?: ListingHandler;
	onRemove?: ListingHandler;
}) {
	return (
		<>
			{onChangePrice && !forItems ? (
				<Button
					disabled={pending}
					onClick={() => onChangePrice(listing)}
					size="sm"
					variant="outline"
				>
					<PencilIcon data-icon="inline-start" />
					Change price
				</Button>
			) : null}
			{onRemove ? (
				<ConfirmButton
					confirmLabel="Remove listing"
					description="The item goes back to your inventory. Nothing is charged."
					disabled={pending}
					onConfirm={() => onRemove(listing)}
					title={`Remove your listing of ${label}?`}
					variant="outline"
				>
					<XIcon data-icon="inline-start" />
					Remove
				</ConfirmButton>
			) : null}
		</>
	);
}

/**
 * Another player's listing: Buy now (asks first, restating the price) or
 * Trade for it (opens the caller's dialog, which asks which copies to give
 * and confirms there). Signed out it is a link to sign in.
 */
export function DealAction({
	listing,
	label,
	forItems,
	signedIn,
	blocked,
	pending,
	signInTo,
	onBuy,
	onTrade,
}: {
	listing: ListingRowData;
	label: string;
	forItems: boolean;
	signedIn: boolean;
	/** The viewer lacks the credits or the wanted items. */
	blocked: boolean;
	pending: boolean;
	signInTo: string;
	onBuy?: ListingHandler;
	onTrade?: ListingHandler;
}) {
	if (!signedIn) {
		return (
			<a
				className={buttonVariants({ size: "sm" })}
				href={steamSignInUrl(signInTo)}
			>
				{forItems ? "Sign in to trade" : "Sign in to buy"}
			</a>
		);
	}
	if (forItems) {
		return onTrade ? (
			<Button
				disabled={pending || blocked}
				onClick={() => onTrade(listing)}
				size="sm"
			>
				<ArrowLeftRightIcon data-icon="inline-start" />
				Trade for it
			</Button>
		) : null;
	}
	return onBuy ? (
		<ConfirmButton
			confirmLabel="Buy now"
			description={
				<>
					<CurrencyAmount amount={listing.price} currency="credits" /> will be
					taken from your balance and the item goes to your inventory.
				</>
			}
			disabled={pending || blocked}
			onConfirm={() => onBuy(listing)}
			title={`Buy ${label} from ${listing.seller.name}?`}
			variant="default"
		>
			Buy now
		</ConfirmButton>
	) : null;
}
