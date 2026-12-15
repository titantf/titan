"use client";

import { MARKET_FEE_BPS } from "@hype/contracts/market-exchange-limits";
import { Button } from "@hype/ui/components/button";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { formatCredits } from "@/lib/format";

/** The fee in plain words, from the one constant ("No fee" while it is 0). */
const FEE_BPS = Number(MARKET_FEE_BPS);
export const feeWords =
	FEE_BPS === 0 ? "No fee" : `A ${FEE_BPS / 100}% fee is taken from the price`;

/**
 * Shown before a listing is made at or below the highest buy order: a buyer
 * is already waiting, so the seller chooses between selling to them right now
 * at their price and listing anyway. Nothing is matched without this choice.
 */
export function SellNowOffer({
	waiting,
	asked,
	pending,
	onSellNow,
	onListAnyway,
}: {
	/** The highest buy order of another player, in cents. */
	waiting: number;
	/** The price the seller typed, in cents. */
	asked: number;
	pending: boolean;
	onSellNow: () => void;
	onListAnyway: () => void;
}) {
	return (
		<div
			className="space-y-2 rounded-xl bg-brand/15 px-3 py-2.5 text-sm sm:col-span-2"
			role="status"
		>
			<p>
				A buyer is waiting at{" "}
				<span className="font-semibold tabular-nums">
					<CreditsIcon className="mr-1 size-3.5 align-[-2px]" />
					<Credits cents={waiting} />
				</span>
				. Sell now for <Credits cents={waiting} /> instead of listing
				{asked < waiting ? ` at ${formatCredits(asked)}` : ""}? The item leaves
				your inventory and the credits are added to your balance right away.{" "}
				{feeWords}.
			</p>
			<div className="flex flex-wrap gap-2">
				<Button disabled={pending} onClick={onSellNow} size="sm" type="button">
					Sell now for
					<CreditsIcon className="size-3.5 scale-100" />
					<Credits cents={waiting} />
				</Button>
				<Button
					disabled={pending}
					onClick={onListAnyway}
					size="sm"
					type="button"
					variant="outline"
				>
					List anyway
				</Button>
			</div>
		</div>
	);
}
