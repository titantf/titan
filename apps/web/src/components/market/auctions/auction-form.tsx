"use client";

import {
	AUCTION_RULES,
	DAY_MS,
	feeOf,
	payoutOf,
	startProblems,
	toCents,
} from "@hype/contracts/auction-rules";
import { Button } from "@hype/ui/components/button";
import { DialogFooter } from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import type { ReactNode } from "react";

import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import {
	creditPrice,
	listingCap,
} from "@/components/market/browse/price-words";
import type { InventoryEntry } from "@/components/market/types";
import { useFormErrors } from "@/hooks/use-form-errors";
import { formatCredits } from "@/lib/format";

import { FEE_PCT, startProblemText } from "./auction-copy";
import { EndTime } from "./countdown";
import { PickedItem } from "./picked-item";
import type { StartAuctionBody } from "./types";

const auctionCapNote = (cap: number) =>
	`Bidding stops at ${formatCredits(cap, { unit: true })} (2× shop price). A bid that high wins at once.`;

/** What the seller fills in. */
export interface AuctionTerms {
	buyout: string;
	durationMs: number;
	startPrice: string;
}

export const NEW_AUCTION: AuctionTerms = {
	buyout: "",
	durationMs: DAY_MS,
	startPrice: "",
};

/**
 * The form of "Start an auction": start price, optional buyout and how
 * long it runs, with what the seller gets and what happens without bids
 * spelled out before the button. The window holds the values (`terms`): this
 * form goes away when it closes or while the shelves show instead.
 */
export function AuctionForm({
	entry,
	now,
	pending,
	shelfLine,
	terms,
	onSubmit,
	onTerms,
}: {
	entry: InventoryEntry | null;
	now: number;
	pending: boolean;
	/** What it takes from the seller's stall, above the button. */
	shelfLine?: ReactNode;
	terms: AuctionTerms;
	onSubmit: (body: StartAuctionBody) => void;
	onTerms: (terms: AuctionTerms) => void;
}) {
	const { buyout, durationMs, startPrice } = terms;
	const form = useFormErrors();
	const cap = entry ? listingCap(creditPrice(entry.item)) : null;
	const start = toCents(startPrice);
	const out = buyout.trim() === "" ? null : toCents(buyout);
	const problems = startProblems({ buyout: out, cap, startPrice: start });
	const buyoutUnreadable = buyout.trim() !== "" && out === null;

	return (
		<form
			// In the phone drawer the parts are the drawer's own, so the button is
			// pinned from the start, not only once the form is scrolled in.
			className="grid gap-x-3 gap-y-4 max-md:contents md:grid-cols-2"
			noValidate
			onSubmit={form.onSubmit(
				() => {
					if (entry) {
						onSubmit({
							buyout: buyout.trim(),
							durationMs,
							inventoryItemId: entry.inventoryItemId,
							startPrice: startPrice.trim(),
						});
					}
				},
				() => ({
					"auction-buyout": buyoutUnreadable
						? "Enter a price in dollars, or leave it empty."
						: problems.buyout && startProblemText(problems.buyout, start, cap),
					"auction-start":
						problems.startPrice &&
						startProblemText(problems.startPrice, start, cap),
					"listing-item": entry ? null : "Pick an item to auction.",
				})
			)}
		>
			<div className="md:col-span-2">
				<PickedItem
					capNote={auctionCapNote}
					entry={entry}
					error={entry ? null : form.error("listing-item")}
				/>
			</div>
			<div className="space-y-1">
				<Label htmlFor="auction-start">
					<CreditsIcon className="size-3.5" />
					Start price ($)
				</Label>
				<Input
					id="auction-start"
					inputMode="decimal"
					onChange={(e) => {
						onTerms({ ...terms, startPrice: e.target.value });
						form.clear("auction-start");
						form.clear("auction-buyout");
					}}
					placeholder="5.00"
					value={startPrice}
					{...form.invalid("auction-start")}
				/>
				{form.error("auction-start")}
			</div>
			<div className="space-y-1">
				<Label htmlFor="auction-buyout">
					<CreditsIcon className="size-3.5" />
					Buyout ($), optional
				</Label>
				<Input
					id="auction-buyout"
					inputMode="decimal"
					onChange={(e) => {
						onTerms({ ...terms, buyout: e.target.value });
						form.clear("auction-buyout");
					}}
					placeholder="None"
					value={buyout}
					{...form.invalid("auction-buyout")}
				/>
				{form.error("auction-buyout")}
			</div>
			<div className="space-y-1.5 md:col-span-2">
				<p className="font-medium text-sm" id="auction-duration">
					Runs for
				</p>
				<ToggleGroup
					aria-labelledby="auction-duration"
					className="flex-wrap"
					onValueChange={(value) => {
						if (value[0]) {
							onTerms({ ...terms, durationMs: Number(value[0]) });
						}
					}}
					size="sm"
					value={[String(durationMs)]}
					variant="outline"
				>
					{AUCTION_RULES.durations.map((d) => (
						<ToggleGroupItem
							className="aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand"
							key={d.ms}
							value={String(d.ms)}
						>
							{d.label}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			</div>
			<dl className="space-y-1.5 rounded-xl bg-muted px-3 py-2.5 text-sm md:col-span-2">
				<div className="flex justify-between gap-3">
					<dt className="text-muted-foreground">Ends</dt>
					<dd>
						<EndTime
							endsAt={new Date(now + durationMs).toISOString()}
							prefix="About"
						/>
					</dd>
				</div>
				<div className="flex justify-between gap-3">
					<dt className="text-muted-foreground">
						If it sells at the start price
					</dt>
					<dd className="tabular-nums">
						{start !== null && start > 0 ? (
							<>
								You get <Credits cents={payoutOf(start)} />
								{FEE_PCT > 0 ? (
									<>
										{" "}
										({FEE_PCT}% fee: <Credits cents={feeOf(start)} />)
									</>
								) : null}
							</>
						) : (
							"Set a start price"
						)}
					</dd>
				</div>
				<div className="flex justify-between gap-3">
					<dt className="text-muted-foreground">With no bids</dt>
					<dd>The item comes back, no fee</dd>
				</div>
			</dl>
			<p className="text-muted-foreground text-xs md:col-span-2">
				You cannot bid on your own auction, and once it has a bid you cannot
				cancel it.
			</p>
			{shelfLine ? <div className="md:col-span-2">{shelfLine}</div> : null}
			<DialogFooter className="md:col-span-2">
				<Button busy={pending} type="submit">
					{pending ? "Starting…" : "Start auction"}
				</Button>
			</DialogFooter>
		</form>
	);
}
