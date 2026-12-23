"use client";

// The merchant band above the Supply Store, the Marketplace, the contracts
// pages (once, in their layouts, #1602) and the Bank.
// The box is reserved at its final height from the first paint, so nothing
// moves when the merc arrives; the 3D stage, the lines and the live data are
// loaded after the page, so none of them weighs on its first load.

import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";

const QuartermasterLive = dynamic(
	() => import("./merchant-live").then((m) => m.QuartermasterLive),
	{ loading: () => null, ssr: false }
);
const BrokerLive = dynamic(
	() => import("./merchant-live").then((m) => m.BrokerLive),
	{ loading: () => null, ssr: false }
);
const HandlerLive = dynamic(
	() => import("./merchant-live").then((m) => m.HandlerLive),
	{ loading: () => null, ssr: false }
);
const VaultkeeperLive = dynamic(
	() => import("./merchant-live").then((m) => m.VaultkeeperLive),
	{ loading: () => null, ssr: false }
);

function MerchantBand({
	children,
	compact = false,
	label,
	wide = false,
}: {
	children: ReactNode;
	/** Lower on a phone, so the page's list still starts on its first screen. */
	compact?: boolean;
	label: string;
	/** As wide as a page of cards (the Workshop's). */
	wide?: boolean;
}) {
	return (
		<aside
			aria-label={label}
			className={cn(
				"mx-auto w-full px-4 sm:pb-4 md:px-6",
				compact ? "pb-2" : "pb-4",
				wide ? "max-w-7xl" : "max-w-6xl"
			)}
			data-page=""
		>
			<div className={cn("sm:h-44", compact ? "h-24" : "h-36")}>{children}</div>
		</aside>
	);
}

/** Engineer, the Quartermaster, on the Supply Store. */
export function SupplyMerchant() {
	return (
		<MerchantBand label="The Quartermaster, Supply Store merchant">
			<QuartermasterLive />
		</MerchantBand>
	);
}

/** Spy, the Broker, on the Marketplace. */
export function MarketMerchant() {
	return (
		<MerchantBand label="The Broker, Marketplace merchant">
			<BrokerLive />
		</MerchantBand>
	);
}

/** Sniper, the Handler, on every tab of Contracts. */
export function ContractsMerchant() {
	return (
		<MerchantBand compact label="The Handler, Contracts merchant">
			<HandlerLive />
		</MerchantBand>
	);
}

/** The Handler again, on the lists of Workshop contracts. */
export function WorkshopContractsMerchant() {
	return (
		<MerchantBand compact label="The Handler, Contracts merchant" wide>
			<HandlerLive />
		</MerchantBand>
	);
}

/** Heavy, the Vaultkeeper, on the Bank. */
export function BankMerchant() {
	return (
		<MerchantBand label="The Vaultkeeper, Bank merchant">
			<VaultkeeperLive />
		</MerchantBand>
	);
}
