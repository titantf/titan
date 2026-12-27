"use client";

import { shownCopyName } from "@hype/contracts/shiny";
import type { UnusualEffectView } from "@hype/contracts/unusual-effects";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftRightIcon, PencilIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { GetCurrencyButton } from "@/components/commerce/swap/get-currency-button";
import { ConfirmButton } from "@/components/core/confirm-button";
import {
	CurrencyAmount,
	CurrencyText,
} from "@/components/core/currency-amount";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Num } from "@/components/core/num";
import { QualityTag } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { ShinyPill } from "@/components/items/shiny-mark";
import { UnusualPill } from "@/components/items/unusual-pill";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { SignInLink } from "@/components/site/sign-in-link";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { formatCredits, formatNumber } from "@/lib/format";

import type { PriceComparison, WantedProgress } from "./browse/price-words";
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
export const priceOnTop = (price: number, t: Translate): string =>
	price > 0
		? t("Items + {price}", { price: formatCredits(price) })
		: t("For items");

/** Why the viewer cannot close the deal, in one line. Null when they can. */
export function blockedReason(
	listing: ListingRowData,
	viewer: ListingViewer,
	forItems: boolean,
	t: Translate
): string | null {
	if (forItems && listing.viewerCanFulfil === false) {
		return t("You do not own everything this seller asks for.");
	}
	const missing = missingCredits(listing, viewer, forItems);
	return missing > 0
		? t("You need {price} more.", {
				price: formatCredits(missing, { unit: true }),
			})
		: null;
}

/** The credits, in cents, that are all the viewer still needs; 0: none. */
export function missingCredits(
	listing: ListingRowData,
	viewer: ListingViewer | null,
	forItems: boolean
): number {
	if (!viewer || (forItems && listing.viewerCanFulfil === false)) {
		return 0;
	}
	return Math.max(0, listing.price - viewer.credits);
}

/** The item at the start of a row: tile, name and quality, linked to its page. */
export function RowItem({
	item,
	href,
}: {
	item: MarketItem | null;
	href: Route;
}) {
	const t = useT();
	return (
		<Link
			className="flex min-w-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-56 sm:shrink-0"
			href={href}
			prefetch={false}
		>
			<ItemTile
				beside="name and quality"
				item={item}
				size={44}
				tooltip={false}
			/>
			<span className="min-w-0">
				<span className="block truncate font-medium text-sm">
					{item ? (
						<ColouredText text={shownCopyName(item)} />
					) : (
						t("Unknown item")
					)}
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
	shiny,
	unusual,
}: {
	/** "Stack of 3". */
	stack: string | null;
	/** Copy number from the old site. */
	serial: string | null | undefined;
	/** A Shiny copy (#313). */
	shiny?: boolean | null;
	/** The effect of an Unusual title (#1449). */
	unusual?: UnusualEffectView | null;
}) {
	const t = useT();
	if (!(stack || serial || shiny || unusual)) {
		return null;
	}
	return (
		<p className="flex flex-wrap gap-1.5 text-xs">
			{shiny ? <ShinyPill /> : null}
			{unusual ? <UnusualPill unusual={unusual} /> : null}
			{stack ? (
				<span className="rounded-md bg-tint-strong px-1.5 py-0.5 font-medium">
					{stack}
				</span>
			) : null}
			{serial ? (
				<span className="rounded-md bg-tint px-1.5 py-0.5 text-muted-foreground tabular-nums">
					{t("Copy #{serial}", { serial })}
				</span>
			) : null}
		</p>
	);
}

function WantTile({ want }: { want: Wants[number] }) {
	const t = useT();
	const many = want.quantity > 1;
	return (
		<li className="relative">
			<ItemTile
				item={want.item}
				note={
					many
						? t("{quantity} wanted", { quantity: formatNumber(want.quantity) })
						: undefined
				}
				size={40}
			/>
			{many ? (
				<span
					aria-hidden="true"
					className="absolute -right-1 -bottom-1 rounded-md bg-foreground px-1 font-semibold text-[11px] text-background tabular-nums"
				>
					×<Num value={want.quantity} />
				</span>
			) : null}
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
	const t = useT();
	if (wants.length === 0) {
		return null;
	}
	const complete = progress ? progress.owned >= progress.needed : false;
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
			<span className="text-muted-foreground text-xs">{t("Wants")}</span>
			<ul aria-label={t("Wanted items")} className="flex flex-wrap gap-1.5">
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
						<span className="sr-only"> credits</span>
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
					<CurrencyText>{compare.label}</CurrencyText>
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
	const t = useT();
	return (
		<>
			{onChangePrice && !(forItems || listing.stopped) ? (
				<Button
					busy={pending}
					onClick={() => onChangePrice(listing)}
					size="sm"
					variant="outline"
				>
					<PencilIcon data-icon="inline-start" />
					{t("Change price")}
				</Button>
			) : null}
			{onRemove ? (
				<ConfirmButton
					busy={pending}
					confirmLabel={t("Remove listing")}
					description={t(
						"The item goes back to your inventory. Nothing is charged."
					)}
					onConfirm={() => onRemove(listing)}
					title={t("Remove your listing of {label}?", { label })}
					variant="outline"
				>
					<XIcon data-icon="inline-start" />
					{t("Remove")}
				</ConfirmButton>
			) : null}
		</>
	);
}

/**
 * Another player's listing: Buy now (asks first, restating the price) or
 * Trade for it (opens the caller's dialog, which asks which copies to give
 * and confirms there). Signed out it is a link to sign in; short of credits
 * it opens the exchange (#2057).
 */
export function DealAction({
	listing,
	label,
	forItems,
	signedIn,
	blocked,
	missing,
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
	/** The credits the viewer is short of (`missingCredits`). */
	missing: number;
	pending: boolean;
	signInTo: string;
	onBuy?: ListingHandler;
	onTrade?: ListingHandler;
}) {
	const t = useT();
	if (listing.stopped) {
		return null;
	}
	if (!signedIn) {
		return (
			<SignInLink
				callbackURL={signInTo}
				className={buttonVariants({ size: "sm" })}
			>
				{forItems ? t("Sign in to trade") : t("Sign in to buy")}
			</SignInLink>
		);
	}
	if (missing > 0 && (forItems ? onTrade : onBuy)) {
		return <GetCurrencyButton amount={missing} currency="credits" size="sm" />;
	}
	if (forItems) {
		return onTrade ? (
			<Button
				busy={pending}
				disabled={blocked}
				onClick={() => onTrade(listing)}
				size="sm"
			>
				<ArrowLeftRightIcon data-icon="inline-start" />
				{t("Trade for it")}
			</Button>
		) : null;
	}
	return onBuy ? (
		<ConfirmButton
			busy={pending}
			confirmLabel={t("Buy now")}
			description={
				<>
					<CurrencyAmount amount={listing.price} currency="credits" /> will be
					taken from your balance and the item goes to your inventory.
				</>
			}
			disabled={blocked}
			onConfirm={() => onBuy(listing)}
			title={t("Buy {label} from {name}?", {
				label,
				name: listing.seller.name,
			})}
			variant="default"
		>
			{t("Buy now")}
		</ConfirmButton>
	) : null;
}
