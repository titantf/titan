"use client";

// The merchant band above the Supply Store, the Marketplace, Contracts and the
// Bank.
// The box is reserved at its final height from the first paint, so nothing
// moves when the merc arrives; the 3D stage, the lines and the live data are
// loaded after the page, so none of them weighs on its first load.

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
	label,
}: {
	children: ReactNode;
	label: string;
}) {
	return (
		<aside
			aria-label={label}
			className="mx-auto w-full max-w-6xl px-4 pb-4 md:px-6"
			data-page=""
		>
			<div className="h-36 sm:h-44">{children}</div>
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

/** Sniper, the Handler, on Contracts. */
export function ContractsMerchant() {
	return (
		<MerchantBand label="The Handler, Contracts merchant">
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
