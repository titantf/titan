"use client";

// The merchant band above the Supply Store, the Marketplace, the contracts
// pages (once, in their layouts, #1602) and the Bank.
// The box is reserved at its final height from the first paint, so nothing
// moves when the merc arrives; the 3D stage, the lines and the live data are
// loaded after the page, so none of them weighs on its first load. Until they
// are in, his class stands there as a picture.

import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";

import type { BoardTab } from "@/components/contracts-hub/hub-tabs";
import { MercStill } from "@/components/tf2/merc-still";

import { MERCHANT_STILLS } from "./merchant-stills";

/**
 * The picture he shows before his chunk is in, in the box MerchantScene gives
 * him: from the first paint on it stays where it is (#1459).
 */
function Standing({
	compact = false,
	who,
}: {
	compact?: boolean;
	who: keyof typeof MERCHANT_STILLS;
}) {
	return (
		<div className={cn("h-full sm:w-36", compact ? "w-16" : "w-24")}>
			<MercStill fetchPriority="low" {...MERCHANT_STILLS[who]} />
		</div>
	);
}

const QuartermasterLive = dynamic(
	() => import("./merchant-live").then((m) => m.QuartermasterLive),
	{ loading: () => <Standing who="quartermaster" />, ssr: false }
);
const BrokerLive = dynamic(
	() => import("./merchant-live").then((m) => m.BrokerLive),
	{ loading: () => <Standing who="broker" />, ssr: false }
);
const HandlerLive = dynamic(
	() => import("./merchant-live").then((m) => m.HandlerLive),
	{ loading: () => <Standing compact who="handler" />, ssr: false }
);
const BoardHandlerLive = dynamic(
	() => import("./merchant-live").then((m) => m.BoardHandlerLive),
	{ loading: () => null, ssr: false }
);
const VaultkeeperLive = dynamic(
	() => import("./merchant-live").then((m) => m.VaultkeeperLive),
	{ loading: () => <Standing who="vaultkeeper" />, ssr: false }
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
			{/* On a phone his name and six lines fit, with a long item name. */}
			<div className={cn("sm:h-44", compact ? "h-24" : "h-40")}>{children}</div>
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
		<MerchantBand label="The Broker, Market merchant">
			<BrokerLive />
		</MerchantBand>
	);
}

/**
 * The Broker's band while the Marketplace loads: his picture in the same box,
 * so the page under it stands where it stays.
 */
export function MarketMerchantWaiting() {
	return (
		<MerchantBand label="The Broker, Market merchant">
			<Standing who="broker" />
		</MerchantBand>
	);
}

/** Sniper, the Handler, above the tabs of Contracts (tabs-merchant.tsx). */
export function ContractsMerchant() {
	return (
		<MerchantBand compact label="The Handler, Contracts merchant">
			<HandlerLive />
		</MerchantBand>
	);
}

/** The Handler in a board tab's banner: he fills the box, the banner speaks. */
export function BoardHandler({
	onSay,
	tab,
}: {
	onSay: (text: string) => void;
	tab: BoardTab;
}) {
	return <BoardHandlerLive onSay={onSay} tab={tab} />;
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
