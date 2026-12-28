"use client";

import {
	type ChemistryPurchaseResult,
	type ChemistryTarget,
	MAX_SETS_PER_PURCHASE,
} from "@hype/contracts/chemistry";
import { CHEMISTRY_RULES } from "@hype/contracts/chemistry-rules";
import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { useState } from "react";
import {
	GetCurrencyButton,
	MissingNote,
} from "@/components/commerce/swap/get-currency-button";
import { AmountControl } from "@/components/core/amount-control";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { CatalogPick, fromDef } from "@/components/items/picker/catalog-pick";
import { useKeptChoices } from "@/hooks/use-kept-choices";
import { useMe } from "@/hooks/use-me";
import { mostAffordable } from "@/lib/amount";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

import { CHEMISTRY_KEY, useBuySet } from "./hooks";

/** The item and how many sets, kept while the player gets gems (#2057). */
interface SetChoices {
	amount: number;
	picked: ChemistryTarget | null;
}
const SET_PLACE = "chemistry-set";

const { gems, rarity } = CHEMISTRY_RULES.shop;
const priceOf = (sets: number) => `${formatNumber(gems * sets)} gems`;

const toItem = (t: ChemistryTarget) => ({
	...fromDef(t.item),
	count: t.owned > 0 ? t.owned : null,
});

async function searchTargets(q: string) {
	const res = await api.get<{ items: ChemistryTarget[] }>(
		"/api/chemistry/targets",
		{ q }
	);
	return res.items;
}

const ownedLine = (t: ChemistryTarget) =>
	t.owned > 0 ? `You own ${formatNumber(t.owned)}` : "You own none yet";

/**
 * What the picker is for, with the price. One element: the label it goes in
 * puts a gap between its parts, which left "5,000 :" with a hole in it.
 */
export function SetLabel() {
	return (
		<span className="leading-snug">
			Buy a {rarity} set for <CurrencyAmount amount={gems} currency="gems" />:
			pick the item it names
		</span>
	);
}

/** Buy the shop set (Holy) for an item you pick: one or several at once. */
export function BuySet() {
	const { data: me } = useMe();
	const balance = me?.balances.gems ?? 0;
	const [amount, setAmount] = useState(1);
	const [picked, setPicked] = useState<ChemistryTarget | null>(null);
	useKeptChoices<SetChoices>(SET_PLACE, true, (kept) => {
		setAmount(kept.amount ?? 1);
		setPicked(kept.picked ?? null);
	});
	const missing = gems * amount - balance;
	const buy = useBuySet((res: ChemistryPurchaseResult) => {
		toast.success(
			res.amount > 1
				? `Bought ${res.amount} × ${res.set.set.name}. Start them below.`
				: `Bought a ${res.set.set.name}. Start it below.`
		);
		setPicked(null);
		setAmount(1);
	});

	return (
		<div className="space-y-3">
			<CatalogPick
				description="Search by name. Copies you own can go into the set."
				id="chem-target"
				label={<SetLabel />}
				meta={ownedLine}
				minSearch={2}
				onPick={setPicked}
				queryKey={(q) => [...CHEMISTRY_KEY, "targets", q]}
				search={searchTargets}
				title={`Item for a ${rarity} Chemistry Set`}
				toItem={toItem}
				value={picked}
			/>
			<ConfirmDialog
				body={
					<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
						<p className="font-medium text-sm">How many sets</p>
						<AmountControl
							className="max-sm:w-full sm:w-64"
							label="How many sets"
							limit={MAX_SETS_PER_PURCHASE}
							most={mostAffordable(balance, gems, MAX_SETS_PER_PURCHASE)}
							onChange={setAmount}
							value={amount}
						/>
						{missing > 0 ? (
							<MissingNote
								amount={missing}
								className="w-full text-muted-foreground text-xs"
								currency="gems"
								price={gems * amount}
							/>
						) : null}
					</div>
				}
				confirmLabel={
					amount > 1
						? `Buy ${amount} for ${priceOf(amount)}`
						: `Buy for ${priceOf(1)}`
				}
				description={
					picked
						? `${amount > 1 ? "Each set" : "It"} takes ${CHEMISTRY_RULES.copiesNeeded[rarity]} copies of ${plainText(picked.item.name)} (you own ${picked.owned} you can add) and gives one ${rarity} ${plainText(picked.item.name)}.`
						: null
				}
				instead={
					missing > 0 ? (
						<GetCurrencyButton
							amount={missing}
							currency="gems"
							keep={{
								choices: { amount, picked } satisfies SetChoices,
								place: SET_PLACE,
							}}
						/>
					) : undefined
				}
				onConfirm={() => {
					if (picked) {
						buy.mutate({ amount, targetItemId: picked.item.itemId });
					}
				}}
				onOpenChange={(open) => (open ? null : setPicked(null))}
				open={picked !== null}
				title={
					picked
						? `Buy ${amount > 1 ? amount : "a"} ${rarity} Chemistry ${amount > 1 ? "Sets" : "Set"}: ${plainText(picked.item.name)}?`
						: "Buy a set?"
				}
			/>
			{buy.isPending ? (
				<Button disabled size="sm" variant="ghost">
					Buying
				</Button>
			) : null}
		</div>
	);
}
