"use client";

import type {
	ChemistryCraftView,
	ChemistrySetView,
} from "@hype/contracts/chemistry";
import {
	CHEMISTRY_RARITIES,
	CHEMISTRY_RULES,
	oneIn,
} from "@hype/contracts/chemistry-rules";
import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { ItemTile } from "@/components/inventory/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { formatNumber } from "@/lib/format";
import { qualityColor } from "@/lib/items";

import { Flask } from "./flask";
import { useStartSet } from "./hooks";

const BLOCK_TEXT: Record<NonNullable<ChemistrySetView["blocked"]>, string> = {
	ALREADY_ACTIVE: "This set is already on your bench.",
	TOO_MANY_ACTIVE: `Your bench is full (${CHEMISTRY_RULES.maxActive} sets).`,
};

/** Unopened sets in your inventory, each with "Start this set". */
export function UnopenedSets({ sets }: { sets: ChemistrySetView[] }) {
	const start = useStartSet();
	return (
		<ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{sets.map((s) => (
				<li
					className="flex items-center gap-3 rounded-lg bg-muted/50 p-3"
					key={s.inventoryId}
				>
					<ItemTile item={s.target} size="sm" tooltip={false} />
					<div className="min-w-0 flex-1 space-y-1">
						<p className="truncate font-medium text-sm">
							<span style={{ color: qualityColor(s.rarity) }}>{s.rarity}</span>{" "}
							Chemistry Set: <ColouredText text={s.target.name} />
						</p>
						<p className="text-muted-foreground text-xs">
							{s.blocked
								? BLOCK_TEXT[s.blocked]
								: `Takes ${s.copiesNeeded} copies, gives one ${s.rarity} ${plainText(s.target.name)}.`}
						</p>
					</div>
					<Button
						disabled={Boolean(s.blocked) || start.isPending}
						onClick={() => start.mutate(s.inventoryId)}
						size="sm"
					>
						Start this set
					</Button>
				</li>
			))}
		</ul>
	);
}

/** Completed crafts, on a shelf. */
export function Shelf({ crafts }: { crafts: ChemistryCraftView[] }) {
	return (
		<div>
			<ul className="flex flex-wrap gap-3">
				{crafts.map((c) => (
					<li key={c.id}>
						<ItemTile item={c.item} size="md" />
					</li>
				))}
			</ul>
			<div aria-hidden="true" className="mt-2 h-2 rounded-sm bg-muted" />
		</div>
	);
}

/** Three drawn steps with the real numbers from the rule table. */
export function HowItWorks() {
	const copies = CHEMISTRY_RULES.copiesNeeded.Holy;
	const { chestQuality, perMillion } = CHEMISTRY_RULES.chestDrop;
	const steps = [
		{
			art: <Flask added={0} needed={copies} rarity="Holy" />,
			text: `Get a set. Every ${chestQuality} chest has a small chance to hold one (Holy ${oneIn(perMillion.Holy)}, Sacred ${oneIn(perMillion.Sacred)}), the shop sells Holy sets for ${formatNumber(CHEMISTRY_RULES.shop.gems)} gems, and staff give them as prizes. Start it here.`,
			title: "1. Start a set",
		},
		{
			art: <Flask added={copies / 2} needed={copies} rarity="Divine" />,
			text: `Pour in ${copies} copies of the item the set names. Poured copies are destroyed. Favourites and the copy you have equipped are only used when you pick them.`,
			title: "2. Fill it",
		},
		{
			art: <Flask added={copies} needed={copies} rarity="Grand" />,
			text: `When it reads ${copies} of ${copies}, complete it: you get one copy of that item in the set's rarity. Abandoning a set loses it and its copies.`,
			title: "3. Complete it",
		},
	];
	return (
		<div className="space-y-4">
			<ol className="grid gap-6 sm:grid-cols-3">
				{steps.map((step) => (
					<li className="grid grid-cols-[4rem_1fr] gap-4" key={step.title}>
						<div className="w-16">{step.art}</div>
						<div className="space-y-1">
							<p className="font-display font-semibold">{step.title}</p>
							<p className="text-muted-foreground text-sm">{step.text}</p>
						</div>
					</li>
				))}
			</ol>
			<p className="text-muted-foreground text-sm">
				Rarities, least to most rare:{" "}
				{CHEMISTRY_RARITIES.map((r, i) => (
					<span key={r}>
						{i > 0 ? ", " : ""}
						<span className="font-medium" style={{ color: qualityColor(r) }}>
							{r}
						</span>
					</span>
				))}
				. Crafted items keep their base item's trading rules and are never sold
				in the shop.
			</p>
		</div>
	);
}
