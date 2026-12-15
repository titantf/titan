"use client";

import type {
	ChemistryPurchaseResult,
	ChemistryTarget,
} from "@hype/contracts/chemistry";
import { CHEMISTRY_RULES } from "@hype/contracts/chemistry-rules";
import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { useDebounced } from "@/components/inventory/hooks";
import { ItemTile } from "@/components/inventory/item-tile";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

import { CHEMISTRY_KEY, useBuySet } from "./hooks";

const { gems, rarity } = CHEMISTRY_RULES.shop;
const price = `${formatNumber(gems)} gems`;

/** Buy the shop set (Holy) for an item you pick. */
export function BuySet() {
	const [search, setSearch] = useState("");
	const [picked, setPicked] = useState<ChemistryTarget | null>(null);
	const q = useDebounced(search.trim(), 300);
	const results = useQuery({
		enabled: q.length >= 2,
		queryFn: () =>
			api.get<{ items: ChemistryTarget[] }>("/api/chemistry/targets", { q }),
		queryKey: [...CHEMISTRY_KEY, "targets", q],
	});
	const buy = useBuySet((res: ChemistryPurchaseResult) => {
		toast.success(`Bought a ${res.set.set.name}. Start it below.`);
		setPicked(null);
	});

	return (
		<div className="space-y-3">
			<Label htmlFor="chem-target">
				Buy a {rarity} set for {price}: pick the item it names
			</Label>
			<Input
				className="max-w-sm"
				id="chem-target"
				onChange={(e) => setSearch(e.target.value)}
				placeholder="Search items (min. 2 characters)"
				value={search}
			/>
			<ul className="flex flex-wrap gap-2">
				{results.data?.items.map((t) => (
					<li key={t.item.itemId}>
						<ItemTile
							count={t.owned > 0 ? t.owned : undefined}
							item={t.item}
							onClick={() => setPicked(t)}
							size="sm"
						/>
					</li>
				))}
			</ul>
			{results.isSuccess && results.data.items.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No item a set can name matches.
				</p>
			) : null}
			<ConfirmDialog
				confirmLabel={`Buy for ${price}`}
				description={
					picked
						? `It takes ${CHEMISTRY_RULES.copiesNeeded[rarity]} copies of ${plainText(picked.item.name)} (you own ${picked.owned} you can add) and gives one ${rarity} ${plainText(picked.item.name)}.`
						: null
				}
				onConfirm={() => {
					if (picked) {
						buy.mutate(picked.item.itemId);
					}
				}}
				onOpenChange={(open) => (open ? null : setPicked(null))}
				open={picked !== null}
				title={
					picked
						? `Buy a ${rarity} Chemistry Set: ${plainText(picked.item.name)}?`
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
