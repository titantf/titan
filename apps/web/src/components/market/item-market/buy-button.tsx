"use client";

import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";
import type { ComponentProps } from "react";
import {
	GetCurrencyButton,
	MissingNote,
} from "@/components/commerce/swap/get-currency-button";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Credits } from "@/components/core/num";
import type { Listing, MarketItem } from "@/components/market/types";
import { PetBrief } from "@/components/pets/pet-brief";
import { useT } from "@/i18n/provider";
import type { MarketViewer } from "./types";

type Size = ComponentProps<typeof ConfirmButton>["size"];

/**
 * Buys one listing after a confirmation that restates the price. Signed out
 * it is a link to the login page; without enough credits it opens the exchange
 * (#2057); on the viewer's own listing it is disabled and says so.
 */
export function BuyButton({
	item,
	listing,
	viewer,
	pending,
	onBuy,
	label,
	size = "sm",
	className,
}: {
	item: MarketItem;
	listing: Listing;
	viewer: MarketViewer | null;
	pending: boolean;
	onBuy: (listing: Listing) => void;
	/** Verb before the price: "Buy" gives "Buy ($12.40)". */
	label?: string;
	size?: Size;
	className?: string;
}) {
	const t = useT();
	const price = (
		<span className="inline-flex items-center">
			(<Credits cents={listing.price} />)
		</span>
	);
	if (!viewer) {
		return (
			<Link className={buttonVariants({ className, size })} href="/login">
				{t("Sign in to buy")} {price}
			</Link>
		);
	}
	const own = viewer.userId === listing.seller.userId;
	const verb = own ? t("Your listing") : (label ?? t("Buy"));
	const missing = listing.price - viewer.credits;
	if (!own && missing > 0) {
		return (
			<div className={cn("flex max-w-44 flex-col items-end gap-1", className)}>
				<GetCurrencyButton amount={missing} currency="credits" size={size} />
				<MissingNote
					amount={missing}
					className="text-right text-muted-foreground text-xs"
					currency="credits"
					price={listing.price}
				/>
			</div>
		);
	}
	return (
		<ConfirmButton
			busy={pending}
			className={className}
			confirmLabel={t("Buy")}
			description={
				<>
					<CurrencyAmount amount={listing.price} currency="credits" /> will be
					taken from your balance.
					<PetBrief className="mt-1.5" pet={listing.item?.pet} />
				</>
			}
			disabled={own}
			onConfirm={() => onBuy(listing)}
			size={size}
			title={t("Buy {item} from {seller}?", {
				item: [item.quality, item.name].filter(Boolean).join(" "),
				seller: listing.seller.name,
			})}
			variant="default"
		>
			{verb} {price}
		</ConfirmButton>
	);
}
