"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";

import { Shelf } from "@/components/market/browse/shelf";
import { countLabel, formatDayUtc } from "@/lib/format";

import {
	type DexCard,
	type DexMine,
	dexCardsFor,
	NO_DEX_FILTERS,
} from "./dex-list";
import { LATE_CARD, SpeciesCard } from "./species-card";

/** Cards in the row; the button shows the others. */
const SHOWN = 12;
/** Cards whose picture loads first: what a phone shows of the row. */
const PRIORITY_CARDS = 3;

/** The newest species with the day each was added, on top of the Petdex. */
export function NewPets({
	cards,
	mine,
	onAll,
}: {
	cards: readonly DexCard[];
	mine: ReadonlyMap<number, DexMine> | null;
	/** Shows every new one in the list below. */
	onAll: () => void;
}) {
	const all = dexCardsFor(
		cards,
		{ ...NO_DEX_FILTERS, isNew: true, sort: "newest" },
		null
	);
	if (all.length === 0) {
		return null;
	}
	return (
		<Shelf
			action={
				all.length > SHOWN ? (
					<Button onClick={onAll} size="sm" variant="secondary">
						All {countLabel(all.length, "new pet")}
					</Button>
				) : null
			}
			id="new-pets"
			title="New pets"
		>
			{all.slice(0, SHOWN).map(({ added, id, name }, index) => (
				<li
					className={cn(
						"flex w-36 shrink-0 snap-start sm:w-40",
						index >= PRIORITY_CARDS && LATE_CARD
					)}
					key={id}
				>
					<SpeciesCard
						id={id}
						isNew
						mine={mine?.get(id)}
						name={name}
						priority={index < PRIORITY_CARDS}
					>
						{added ? `Added ${formatDayUtc(added)}` : "Just added"}
					</SpeciesCard>
				</li>
			))}
		</Shelf>
	);
}
