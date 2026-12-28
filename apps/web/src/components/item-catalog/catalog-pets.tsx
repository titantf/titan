import { PETDEX_PATH } from "@hype/contracts/pets/picture";
import { EGG_SPECIES, type PetSpecies } from "@hype/contracts/pets/species";
import type { Route } from "next";
import Link from "next/link";

import {
	SPECIES_GRID,
	SpeciesCard,
} from "@/components/pets/petdex/species-card";
import { countLabel } from "@/lib/format";

import type { CatalogListState } from "./url-state";

/** Cards of one search; the Petdex shows the others. */
const SHOWN = 12;
/** One letter is in nearly every name. */
const MIN_SEARCH = 2;

/**
 * The species whose name has the search in it (#3608). The catalog's own list
 * has no pets, so a search for one leads to its page in the Petdex.
 */
export function petsMatching({
	q,
	type,
}: Pick<CatalogListState, "q" | "type">): PetSpecies[] {
	const text = q.trim().toLowerCase();
	if (type || text.length < MIN_SEARCH) {
		return [];
	}
	return EGG_SPECIES.filter(({ name }) => name.toLowerCase().includes(text));
}

/** The pets a search of the catalog finds, over its items. */
export function CatalogPets({
	pets,
	q,
}: {
	pets: readonly PetSpecies[];
	q: string;
}) {
	return (
		<section aria-labelledby="catalog-pets-title" className="space-y-4">
			<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
				<h2
					className="font-display font-extrabold text-lg uppercase leading-none sm:text-xl"
					id="catalog-pets-title"
				>
					Pets
				</h2>
				<Link
					className="text-muted-foreground text-sm underline underline-offset-2 hover:text-foreground"
					href={`${PETDEX_PATH}?q=${encodeURIComponent(q.trim())}` as Route}
				>
					{countLabel(pets.length, "pet")} in the Petdex
				</Link>
			</div>
			<ul className={SPECIES_GRID}>
				{pets.slice(0, SHOWN).map(({ id, name }) => (
					<li className="flex" key={id}>
						<SpeciesCard id={id} name={name} />
					</li>
				))}
			</ul>
		</section>
	);
}
