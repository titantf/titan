"use client";

import type { PetBookResponse } from "@hype/contracts/pets/api";
import { PET_EGG_KEYS, petEggName } from "@hype/contracts/pets/eggs";
import {
	SPECIAL_EGG_KEYS,
	SPECIAL_EGGS,
} from "@hype/contracts/pets/special-eggs";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";

import {
	ListBar,
	type ListFilter,
	NoMatch,
} from "@/components/items/picker/list-bar";
import { sortList } from "@/components/items/picker/list-sort";
import { PinnedBar } from "@/components/site/pinned-bar";
import { QueryError } from "@/components/site/query-state";
import {
	RememberedList,
	RememberedReset,
} from "@/components/site/remembered-list";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { countLabel, formatNumber } from "@/lib/format";
import { qualityColor } from "@/lib/items";

import {
	countsNote,
	DEX_EGGS,
	DEX_RARITIES,
	DEX_SEARCH_MAX,
	DEX_SORTS,
	type DexCard,
	type DexFilters,
	type DexMine,
	dexCardsFor,
	dexHref,
	isDexFiltered,
	NO_DEX_FILTERS,
	parseDexFilters,
} from "./dex-list";
import { NewPets } from "./new-pets";
import { PetProgress } from "./pet-progress";
import { LATE_CARD, SPECIES_GRID, SpeciesCard } from "./species-card";
import { usePetBook } from "./use-pet-book";

/** Cards whose picture loads first: a phone shows this row under the new pets too. */
const PRIORITY_CARDS = 2;
/** The cards a phone shows at once; a larger screen lays out the others it shows. */
const FIRST_CARDS = 4;

const SORTS = sortList(DEX_SORTS);
const EGG_NAMES: Readonly<Record<string, string>> = Object.fromEntries([
	...PET_EGG_KEYS.map((key) => [key, petEggName(key)]),
	...SPECIAL_EGG_KEYS.map((key) => [key, SPECIAL_EGGS[key].name]),
]);
const FOUND_NAMES: Readonly<Record<string, string>> = {
	no: "Not found yet",
	yes: "Found",
};

const values = (list: readonly string[]) => list.map((value) => ({ value }));
const EGGS = values(DEX_EGGS);
const RARITIES = values(DEX_RARITIES);
const FOUND = values(["yes", "no"]);

/** "12 exist"; nothing while the count is not known. */
function existLine(exist: number | null): string | null {
	if (exist === null) {
		return null;
	}
	if (exist === 0) {
		return "None yet";
	}
	return exist === 1 ? "1 exists" : `${formatNumber(exist)} exist`;
}

function filterMenus(
	{ egg, found, rarity }: DexFilters,
	set: (patch: Partial<DexFilters>) => void,
	signedIn: boolean
): ListFilter[] {
	// Each menu only has values its own list knows.
	const menus: ListFilter[] = [
		{
			anyLabel: "All eggs",
			display: (value) => EGG_NAMES[value] ?? value,
			facets: EGGS,
			label: "Hatches from",
			onChange: (value) => set({ egg: value as DexFilters["egg"] }),
			value: egg,
		},
		{
			anyLabel: "All rarities",
			colorOf: qualityColor,
			facets: RARITIES,
			label: "Rarity",
			onChange: (value) => set({ rarity: value as DexFilters["rarity"] }),
			value: rarity,
		},
	];
	if (signedIn) {
		menus.unshift({
			anyLabel: "Found or not",
			display: (value) => FOUND_NAMES[value] ?? value,
			facets: FOUND,
			label: "Found",
			onChange: (value) => set({ found: value as DexFilters["found"] }),
			value: found,
		});
	}
	return menus;
}

/**
 * The Petdex (#3608): the viewer's own progress, the newest pets, then every
 * species once. All cards are on the page, so the search and the filters
 * answer at once; the address follows, and the choices are kept (#1623).
 */
export function Petdex({
	book,
	cards,
	signedIn,
}: {
	/** The viewer's own pet book, when the server could read it. */
	book?: PetBookResponse;
	cards: readonly DexCard[];
	signedIn: boolean;
}) {
	// Not from the server: Back brings the page as it was first sent, while
	// the address has the choices made since.
	const params = useSearchParams();
	// The counts come with the page, so Retry reads the page again.
	const router = useRouter();
	const [reading, startReading] = useTransition();
	const [filters, setFilters] = useState(() =>
		parseDexFilters(Object.fromEntries(params))
	);
	const own = usePetBook("me", { enabled: signedIn, initial: book });
	const species = signedIn ? own.data?.species : undefined;
	const mine = useMemo(
		() =>
			species
				? new Map<number, DexMine>(species.map((entry) => [entry.id, entry]))
				: null,
		[species]
	);

	// The address waits for a pause in typing; the list does not.
	const q = useDebouncedValue(filters.q, 300);
	const href = dexHref({ ...filters, q });
	useEffect(() => {
		window.history.replaceState(null, "", href);
	}, [href]);

	/** Shows the saved filters and order, or the default ones. */
	const open = (address: string) => {
		const asked = new URL(address, window.location.origin).searchParams;
		setFilters(parseDexFilters(Object.fromEntries(asked)));
	};
	const set = (patch: Partial<DexFilters>) =>
		setFilters((before) => ({ ...before, ...patch }));
	const clear = () => setFilters({ ...NO_DEX_FILTERS, sort: filters.sort });

	const shown = dexCardsFor(cards, filters, mine);
	const filtered = isDexFiltered(filters);
	const note = countsNote(cards, filters);
	return (
		<RememberedList
			choices="egg found new rarity sort"
			className="block"
			go={open}
			linkedBy="q"
			name="petdex"
		>
			<div className="space-y-6">
				{signedIn && own.data ? <PetProgress book={own.data} /> : null}
				{signedIn && own.error && !own.data ? (
					<QueryError
						error={own.error}
						onRetry={() => own.refetch()}
						title="Couldn't load your pet book"
					/>
				) : null}
				{filtered ? null : (
					<NewPets
						cards={cards}
						mine={mine}
						onAll={() => setFilters({ ...NO_DEX_FILTERS, isNew: true })}
					/>
				)}
				<PinnedBar>
					<ListBar
						action={<RememberedReset />}
						filters={filterMenus(filters, set, signedIn)}
						noun="pets"
						onClear={clear}
						pills={[
							{
								label: "New",
								on: filters.isNew,
								onChange: (isNew) => set({ isNew }),
							},
						]}
						search={{
							label: "Search the Petdex",
							max: DEX_SEARCH_MAX,
							onChange: (text) => set({ q: text.slice(0, DEX_SEARCH_MAX) }),
							placeholder: "Name or number",
							value: filters.q,
						}}
						shown={shown.length}
						sort={{
							...SORTS,
							onChange: (sort) => set({ sort: sort as DexFilters["sort"] }),
							value: filters.sort,
						}}
					/>
				</PinnedBar>
				<section aria-labelledby="petdex-list-title" className="space-y-4">
					<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
						<h2
							className="font-display font-extrabold text-lg uppercase leading-none sm:text-xl"
							id="petdex-list-title"
						>
							{filtered ? "Results" : "All pets"}
						</h2>
						<p className="text-muted-foreground text-sm" role="status">
							{countLabel(shown.length, "species", "species")}
						</p>
					</div>
					{note ? (
						<div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
							<p>{note}</p>
							<Button
								disabled={reading}
								onClick={() => startReading(() => router.refresh())}
								size="sm"
								variant="outline"
							>
								{reading ? "Loading…" : "Retry"}
							</Button>
						</div>
					) : null}
					{shown.length === 0 ? (
						<NoMatch onClear={clear} title="No pet matches" />
					) : (
						<ul className={SPECIES_GRID}>
							{shown.map(({ exist, id, isNew, name }, index) => (
								<li
									className={cn("flex", index >= FIRST_CARDS && LATE_CARD)}
									key={id}
								>
									<SpeciesCard
										id={id}
										isNew={isNew}
										mine={mine?.get(id)}
										name={name}
										priority={index < PRIORITY_CARDS}
									>
										{existLine(exist)}
									</SpeciesCard>
								</li>
							))}
						</ul>
					)}
				</section>
			</div>
		</RememberedList>
	);
}
