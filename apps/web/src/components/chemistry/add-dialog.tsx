"use client";

import type { ChemistryProgressView } from "@hype/contracts/chemistry";
import { MAX_BUY_AMOUNT } from "@hype/contracts/commerce";
import { canBeUnusual } from "@hype/contracts/unusual-effects";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Label } from "@hype/ui/components/label";
import { useState } from "react";

import { ShopPrice } from "@/components/commerce/shop-price";
import {
	GetCurrencyButton,
	MissingNote,
} from "@/components/commerce/swap/get-currency-button";
import {
	toastBought,
	useItemPurchase,
} from "@/components/commerce/use-item-purchase";
import { AmountControl } from "@/components/core/amount-control";
import { clampAmount } from "@/lib/amount";

import { useAddCopies } from "./hooks";

/** What the player picked for a set, kept while they get credits (#2057). */
export interface AddChoices {
	/** null: all of them. */
	count: number | null;
	includeProtected: boolean;
	run: string;
}
export const CHEMISTRY_PLACE = "chemistry";

/**
 * Pour copies into a running set: how many, the running total, confirm. The
 * copies the player does not have yet are bought here in one go (#1823).
 */
export function AddCopiesDialog({
	onOpenChange,
	run,
	start,
}: {
	onOpenChange: (open: boolean) => void;
	run: ChemistryProgressView | null;
	/** What was picked before; null: nothing yet. */
	start: Partial<AddChoices> | null;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={run !== null}>
			<DialogContent className="sm:max-w-md">
				{run ? (
					<AddCopiesForm
						onDone={() => onOpenChange(false)}
						run={run}
						start={start}
					/>
				) : null}
			</DialogContent>
		</Dialog>
	);
}

const copies = (n: number) => `${n} ${n === 1 ? "copy" : "copies"}`;

function AddCopiesForm({
	onDone,
	run,
	start,
}: {
	onDone: () => void;
	run: ChemistryProgressView;
	start: Partial<AddChoices> | null;
}) {
	const [includeProtected, setIncludeProtected] = useState(
		start?.includeProtected === true
	);
	const room = run.needed - run.added;
	const available = run.eligible + (includeProtected ? run.protectedCopies : 0);
	const max = Math.min(room, available);
	// null: all of them, also after more were bought.
	const [count, setCount] = useState<number | null>(start?.count ?? null);
	const value = max === 0 ? 0 : clampAmount(count ?? max, 1, max);
	const add = useAddCopies(onDone);
	const { name } = run.target;

	return (
		<>
			<DialogHeader>
				<DialogTitle>Add copies of {name}</DialogTitle>
				<DialogDescription>
					You own {copies(run.eligible)} you can add
					{run.protectedCopies > 0
						? `, plus ${run.protectedCopies} favourited or equipped`
						: ""}
					. The set takes {room} more.
					{canBeUnusual(run.target.type)
						? " Copies that are Unusual, Shiny, painted, renamed, given a text of your own, styled, resized or worn on a pet, in an open trade or count kills are never added."
						: " Copies that are Shiny, painted, renamed, given a text of your own, styled, resized or worn on a pet, in an open trade or count kills are never added."}
				</DialogDescription>
			</DialogHeader>
			<div className="space-y-4">
				{max > 0 ? (
					<AmountControl
						className="max-sm:w-full sm:w-72"
						label="Copies to add"
						limit={max}
						most={max}
						onChange={setCount}
						value={value}
					/>
				) : null}
				{run.protectedCopies > 0 ? (
					<div className="flex items-start gap-2">
						<Checkbox
							checked={includeProtected}
							id="chem-protected"
							onCheckedChange={(checked) => {
								setIncludeProtected(checked === true);
								setCount(null);
							}}
						/>
						<Label
							className="font-normal leading-snug"
							htmlFor="chem-protected"
						>
							Also add my favourited copies and the copy I have equipped
						</Label>
					</div>
				) : null}
				<BuyMissing
					choices={{ count, includeProtected, run: run.id }}
					itemId={run.target.itemId}
					missing={room - available}
				/>
				<p className="font-display text-2xl tabular-nums">
					{run.added + value} of {run.needed}
				</p>
				<p className="text-muted-foreground text-sm">
					{value > 0
						? `Pour ${copies(value)} of ${name} into the ${run.rarity} set? They are destroyed and cannot come back out.`
						: "You have no copies of this item to add."}
				</p>
			</div>
			<DialogFooter>
				<Button
					busy={add.isPending}
					disabled={value < 1}
					onClick={() =>
						add.mutate({ count: value, id: run.id, includeProtected })
					}
				>
					Add {copies(value)}
				</Button>
			</DialogFooter>
		</>
	);
}

/** Buys the copies the set still needs, when the shop sells the item. */
function BuyMissing({
	choices,
	itemId,
	missing,
}: {
	choices: AddChoices;
	itemId: string;
	missing: number;
}) {
	const amount = Math.min(missing, MAX_BUY_AMOUNT);
	const buying = useItemPurchase(
		missing > 0 ? itemId : null,
		toastBought,
		amount
	);
	if (missing <= 0 || !buying.item?.purchasable) {
		return null;
	}
	const { currency = "credits", salePrice } = buying.item;
	const total = salePrice * amount;
	const short = total - buying.balance;
	return (
		<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2.5 text-sm">
			<div className="space-y-1">
				<p>
					You are {copies(missing)} short.
					{missing > amount ? ` The shop sells ${amount} at a time.` : ""}
				</p>
				{short > 0 ? (
					<MissingNote amount={short} currency={currency} price={total} />
				) : null}
			</div>
			{short > 0 ? (
				<GetCurrencyButton
					amount={short}
					currency={currency}
					keep={{ choices, place: CHEMISTRY_PLACE }}
					variant="secondary"
				/>
			) : (
				<Button
					busy={buying.buyPending}
					onClick={buying.onBuy}
					variant="secondary"
				>
					Buy {missing > amount ? amount : `the ${amount} missing`} ·
					<ShopPrice amount={total} currency={currency} />
				</Button>
			)}
		</div>
	);
}
