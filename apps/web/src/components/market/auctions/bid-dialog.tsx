"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useState } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { ItemImage } from "@/components/market/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { useFormErrors } from "@/hooks/use-form-errors";
import { formatCredits } from "@/lib/format";

import { clockText } from "./auction-clock";
import { bidProblemText } from "./auction-copy";
import {
	auctionPhase,
	bidProblem,
	bidSuggestions,
	chargedBid,
	holdForBid,
	msLeft,
	nextMinBid,
	toCents,
	toInput,
} from "./auction-rules";
import type { Auction } from "./types";

/** The submit button: the amount charged, and whether it buys the item. */
function submitLabel(charged: number | null, buysOut: boolean): ReactNode {
	if (charged === null) {
		return "Place bid";
	}
	return (
		<>
			{buysOut ? "Buy now for" : "Place bid of"}
			<CreditsIcon className="size-4 scale-100" />
			<Credits cents={charged} />
		</>
	);
}

/** The item, its current or starting price and the time left. */
function BidItemLine({
	auction,
	closing,
	now,
}: {
	auction: Auction;
	closing: boolean;
	now: number;
}) {
	return (
		<div className="flex items-center gap-3">
			<ItemImage
				className="size-12 shrink-0"
				item={auction.item}
				preview={false}
			/>
			<div className="min-w-0 text-sm">
				<p className="truncate font-medium">
					{auction.item.quality} <ColouredText text={auction.item.name} />
				</p>
				<p className="text-muted-foreground tabular-nums">
					{auction.currentBid === null
						? `Starts at ${formatCredits(auction.startPrice)}`
						: `Current bid ${formatCredits(auction.currentBid)}`}
					,{" "}
					<span className={cn(closing && "font-semibold text-warning")}>
						{clockText(msLeft(auction, now))} left
					</span>
				</p>
			</div>
		</div>
	);
}

/** What is held now, the balance after and when the hold comes back. */
function BidHoldFacts({
	stake,
	hold,
	credits,
	buysOut,
}: {
	stake: Auction["viewer"];
	hold: number | null;
	credits: number;
	buysOut: boolean;
}) {
	return (
		<dl className="space-y-1.5 rounded-xl bg-muted px-3 py-2.5 text-sm">
			<div className="flex justify-between gap-3">
				<dt className="text-muted-foreground">
					{stake?.leading
						? `Held now, on top of your ${formatCredits(stake.myBid ?? 0)}`
						: "Held now"}
				</dt>
				<dd className="inline-flex items-center gap-1 font-semibold tabular-nums">
					{hold === null ? (
						"None"
					) : (
						<>
							<CreditsIcon className="size-3.5" />
							<Credits cents={hold} />
						</>
					)}
				</dd>
			</div>
			<div className="flex justify-between gap-3">
				<dt className="text-muted-foreground">Balance after</dt>
				<dd className="inline-flex items-center gap-1 tabular-nums">
					{hold === null || hold <= credits ? (
						<CreditsIcon className="size-3.5" />
					) : null}
					{hold === null && formatCredits(credits)}
					{hold !== null && hold <= credits
						? formatCredits(credits - hold)
						: null}
					{hold !== null && hold > credits ? "Not enough credits" : null}
				</dd>
			</div>
			<div className="flex justify-between gap-3">
				<dt className="text-muted-foreground">Comes back</dt>
				<dd>{buysOut ? "No, you buy the item" : "When you are outbid"}</dd>
			</div>
		</dl>
	);
}

/**
 * "Place a bid": the amount, what is held from the balance now and when it
 * comes back. The minimum follows the auction while the dialog is open: if
 * someone bids first, the dialog says so instead of failing on submit.
 * Mount it with a new `key` per opening, so it starts from the minimum bid.
 */
export function BidDialog({
	open,
	onOpenChange,
	auction,
	credits,
	now,
	pending = false,
	onSubmit,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	auction: Auction;
	/** The viewer's spendable credits, in cents. */
	credits: number;
	now: number;
	pending?: boolean;
	/** The bid in cents, already checked against the rules. */
	onSubmit: (amount: number) => void;
}) {
	const min = nextMinBid(auction);
	const [amount, setAmount] = useState(toInput(min));
	const [seenMin, setSeenMin] = useState(min);
	const form = useFormErrors();
	const stake = auction.viewer;
	const cents = toCents(amount);
	const charged = cents === null ? null : chargedBid(cents, auction.buyout);
	const hold = charged === null ? null : holdForBid(charged, stake);
	const problem = bidProblem({ amount: cents, auction, credits, now });
	const closing = auctionPhase(auction, now) === "closing";
	const buysOut = charged !== null && charged === auction.buyout;
	const pick = (value: number) => {
		setAmount(toInput(value));
		setSeenMin(min);
		form.clear("bid-amount");
	};

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>
						{stake?.leading ? "Raise your bid" : "Place a bid"}
					</DialogTitle>
					<DialogDescription>
						Your bid is held from your balance. It comes back the moment someone
						outbids you. If you win, it pays for the item.
					</DialogDescription>
				</DialogHeader>
				<BidItemLine auction={auction} closing={closing} now={now} />
				{min === seenMin ? null : (
					<p
						className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warning/10 px-3 py-2 text-sm"
						role="status"
					>
						Someone just bid. The minimum is now <Credits cents={min} />.
						<Button onClick={() => pick(min)} size="sm" variant="outline">
							Use
							<CreditsIcon className="size-3.5 scale-100" />
							<Credits cents={min} />
						</Button>
					</p>
				)}
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => {
							if (charged !== null) {
								onSubmit(charged);
							}
						},
						() => ({
							"bid-amount": problem
								? bidProblemText(problem, { credits, hold: hold ?? 0, min })
								: null,
						})
					)}
				>
					<div className="space-y-1.5">
						<Label htmlFor="bid-amount">Your bid ($)</Label>
						<Input
							id="bid-amount"
							inputMode="decimal"
							onChange={(e) => {
								setAmount(e.target.value);
								form.clear("bid-amount");
							}}
							value={amount}
							{...form.invalid("bid-amount")}
						/>
						{form.error("bid-amount")}
						<div className="flex flex-wrap gap-1.5 pt-0.5">
							{bidSuggestions(auction).map((value, index) => (
								<Button
									aria-pressed={cents === value}
									className="aria-pressed:bg-brand aria-pressed:text-brand-foreground"
									key={value}
									onClick={() => pick(value)}
									size="sm"
									type="button"
									variant="outline"
								>
									{index === 0 ? "Minimum " : ""}
									<CreditsIcon className="size-3.5 scale-100" />
									<Credits cents={value} />
								</Button>
							))}
						</div>
					</div>
					<BidHoldFacts
						buysOut={buysOut}
						credits={credits}
						hold={hold}
						stake={stake}
					/>
					{closing && !buysOut ? (
						<p className="text-muted-foreground text-xs">
							Final 5 minutes: this bid sets the clock back to 5:00.
						</p>
					) : null}
					{auction.buyout === null ? null : (
						<p className="text-muted-foreground text-xs">
							A bid of <Credits cents={auction.buyout} /> or more buys the item
							at once for <Credits cents={auction.buyout} />.
						</p>
					)}
					<DialogFooter>
						<Button disabled={pending} type="submit">
							{submitLabel(charged, buysOut)}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
