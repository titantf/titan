"use client";

import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";
import type { ComponentProps } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import type { Listing, MarketItem } from "@/components/market/types";
import { formatCredits } from "@/lib/format";
import type { MarketViewer } from "./types";

type Size = ComponentProps<typeof ConfirmButton>["size"];

/**
 * Buys one listing after a confirmation that restates the price. Signed out
 * it is a link to the login page; on the viewer's own listing, or without
 * enough credits, it is disabled.
 */
export function BuyButton({
	item,
	listing,
	viewer,
	pending,
	onBuy,
	label = "Buy",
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
	const coin = size === "sm" ? "size-3.5" : "size-4";
	const price = (
		<span className="inline-flex items-center">
			(<CreditsIcon className={cn("mr-0.5 scale-100", coin)} />
			<Credits cents={listing.price} />)
		</span>
	);
	if (!viewer) {
		return (
			<Link className={buttonVariants({ className, size })} href="/login">
				Login to {label} {price}
			</Link>
		);
	}
	const own = viewer.userId === listing.seller.userId;
	return (
		<ConfirmButton
			className={className}
			confirmLabel="Buy"
			description={`${formatCredits(listing.price, { unit: true })} will be taken from your balance.`}
			disabled={own || viewer.credits < listing.price || pending}
			onConfirm={() => onBuy(listing)}
			size={size}
			title={`Buy ${[item.quality, item.name].filter(Boolean).join(" ")} from ${listing.seller.name}?`}
			variant="default"
		>
			{label} {price}
		</ConfirmButton>
	);
}
