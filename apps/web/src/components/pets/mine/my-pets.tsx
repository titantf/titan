"use client";

import type { OwnPet, PetFoodStock } from "@hype/contracts/pets/api";
import {
	PET_GENDER_LABELS,
	PET_GENDERS,
	type PetGender,
} from "@hype/contracts/pets/gender";
import type { AwayPet } from "@hype/contracts/pets/mine";
import { Button } from "@hype/ui/components/button";
import { EggIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { BulkActionBar } from "@/components/admin/bulk/bulk-bar";
import { useBulkSelection } from "@/components/admin/bulk/use-bulk-selection";
import { useIsMinor } from "@/components/age/use-minor";
import {
	ListBar,
	type ListFilter,
	NoMatch,
} from "@/components/items/picker/list-bar";
import { sortList } from "@/components/items/picker/list-sort";
import { useChunks } from "@/components/items/picker/use-chunks";
import { QueryError } from "@/components/site/query-state";
import {
	RememberedList,
	RememberedReset,
} from "@/components/site/remembered-list";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useServerNow } from "@/hooks/use-server-now";
import { countLabel, formatNumberFull } from "@/lib/format";
import { qualityColor } from "@/lib/items";

import { EggKinds } from "../egg-kinds";
import { PetTrips } from "../expeditions/pet-trips";
import { useAwayPets, useEveryOwnPet } from "../pet-api";
import { petChoices } from "../pet-choice";
import { DEX_RARITIES } from "../petdex/dex-list";
import { useFavouritePets, useFeedPets } from "./mine-api";
import {
	everyPet,
	listTitle,
	MINE_SEARCH_MAX,
	MINE_SORTS,
	type MineFilters,
	type MyPet,
	mineHref,
	minePetsFor,
	mineView,
	NO_MINE_FILTERS,
	PET_STATUSES,
	parseMineFilters,
	sellable,
	speciesOf,
	statusLine,
	tripHref,
} from "./mine-list";
import { MyPetCard } from "./my-pet-card";
import {
	allFavourites,
	type SeveralAct,
	severalActions,
} from "./my-pets-actions";
import { MyPetsSkeleton, PETS_GRID } from "./my-pets-skeleton";
import type { PetWindow } from "./my-pets-windows";
import { useMineFilters } from "./use-mine-filters";

/* The windows are a chunk of their own, loaded on first open
   (scripts/webperf/bundle-budget.ts). */
const MyPetsWindows = dynamic(
	() => import("./my-pets-windows").then((m) => m.MyPetsWindows),
	{ ssr: false }
);

/** Cards whose picture loads first: the phone's first row. */
const PRIORITY_CARDS = 2;
const LEVELS = Array.from({ length: 10 }, (_, at) => String(at + 1));
const SORTS = sortList(MINE_SORTS);
const STATUS_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
	PET_STATUSES.map(({ label, value }) => [value, label])
);

const values = (list: Iterable<string>) =>
	Array.from(list, (value) => ({ value }));

function filterMenus(
	{ gender, level, rarity, species, status }: MineFilters,
	set: (patch: Partial<MineFilters>) => void,
	kinds: ReadonlyMap<string, string>
): ListFilter[] {
	// Each menu only has values its own list knows.
	return [
		{
			anyLabel: "Anywhere",
			display: (value) => STATUS_NAMES[value] ?? value,
			facets: values(PET_STATUSES.map(({ value }) => value)),
			label: "What it does",
			onChange: (value) => set({ status: value as MineFilters["status"] }),
			value: status,
		},
		{
			anyLabel: "All species",
			display: (value) => kinds.get(value) ?? "A species you don't have",
			facets: values(kinds.keys()),
			label: "Species",
			onChange: (value) => set({ species: value }),
			value: species,
		},
		{
			anyLabel: "All rarities",
			colorOf: qualityColor,
			facets: values(DEX_RARITIES),
			label: "Rarity",
			onChange: (value) => set({ rarity: value as MineFilters["rarity"] }),
			value: rarity,
		},
		{
			anyLabel: "All levels",
			display: (value) => `Level ${value}`,
			facets: values(LEVELS),
			label: "Level",
			onChange: (value) => set({ level: value }),
			value: level,
		},
		{
			anyLabel: "Any gender",
			display: (value) => PET_GENDER_LABELS[value as PetGender]?.word ?? value,
			facets: values(PET_GENDERS),
			label: "Gender",
			onChange: (value) => set({ gender: value as MineFilters["gender"] }),
			value: gender,
		},
	];
}

/** A player without a pet: how to get the first one. */
function NoPets({ minor }: { minor: boolean }) {
	return (
		<section
			aria-labelledby="no-pets-title"
			className="flex flex-col items-center gap-3 rounded-xl bg-card px-6 py-12 text-center"
		>
			<EggIcon aria-hidden="true" className="size-10 text-muted-foreground" />
			<h2 className="font-semibold text-lg" id="no-pets-title">
				You have no pets yet
			</h2>
			<p className="max-w-prose text-balance text-muted-foreground text-sm">
				{minor
					? "You can look at every pet in the Petdex."
					: "A pet hatches from a Pet Egg. You get one in the shop, from other players on the Market, and every 31 days with Titan+. Your eggs show here, with a button to hatch them."}
			</p>
			<div className="flex flex-wrap justify-center gap-2">
				{minor ? null : (
					<Button
						nativeButton={false}
						render={<Link href={"/shop?q=Pet+Egg" as Route} />}
						size="sm"
					>
						See Pet Eggs in the shop
					</Button>
				)}
				<Button
					nativeButton={false}
					render={<Link href="/pets" />}
					size="sm"
					variant="outline"
				>
					Open the Petdex
				</Button>
			</div>
		</section>
	);
}

/** The cards, some at a time: a player can have hundreds of pets. */
function PetGrid({
	card,
	pets,
}: {
	card: (pet: MyPet, priority: boolean) => ReactNode;
	pets: readonly MyPet[];
}) {
	const { end, more, shown } = useChunks<HTMLLIElement, MyPet>(pets);
	return (
		<ul className={PETS_GRID}>
			{shown.map((pet, index) => (
				<li className="flex" key={pet.id}>
					{card(pet, index < PRIORITY_CARDS)}
				</li>
			))}
			{more ? (
				<li aria-hidden="true" className="col-span-full h-px" ref={end} />
			) : null}
		</ul>
	);
}

function PetList({
	foods,
	minor,
	note,
	onRetry,
	pets,
	whole,
}: {
	foods: readonly PetFoodStock[];
	minor: boolean;
	/** Which pets the list lacks. */
	note: string | null;
	/** Reads those pets again; only when that failed. */
	onRetry?: () => void;
	pets: readonly MyPet[];
	/** Every pet of the player is in `pets`. */
	whole: boolean;
}) {
	const router = useRouter();
	const now = new Date(useServerNow(60_000));
	const [filters, setFilters] = useMineFilters();
	const [open, setOpen] = useState<PetWindow | null>(null);

	// The address waits for a pause in typing; the list does not.
	const q = useDebouncedValue(filters.q, 300);
	const href = mineHref({ ...filters, q });
	useEffect(() => {
		window.history.replaceState(null, "", href);
	}, [href]);

	const go = (address: string) => {
		const asked = new URL(address, window.location.origin).searchParams;
		setFilters(parseMineFilters(Object.fromEntries(asked)));
	};
	const set = (patch: Partial<MineFilters>) =>
		setFilters((before) => ({ ...before, ...patch }));
	const clear = () => setFilters({ ...NO_MINE_FILTERS, sort: filters.sort });

	const shown = minePetsFor(pets, filters, now);
	const atHome = pets.flatMap(({ away, own }) => (away ? [] : [own]));
	const pickable = shown.flatMap(({ away, id }) => (away ? [] : [id]));
	const selection = useBulkSelection(
		pickable,
		pickable.length,
		mineHref(filters)
	);
	const chosen = new Set(selection.ids);
	const picked = atHome.filter(({ id }) => chosen.has(id));

	const heart = useFavouritePets();
	const feed = useFeedPets(selection.clear);
	const hearting = new Set(heart.isPending ? heart.variables.ids : []);
	const act = (what: SeveralAct) => {
		const ids = picked.map(({ id }) => id);
		switch (what) {
			case "favourite":
				heart.mutate({ favourite: !allFavourites(picked), ids });
				break;
			case "feed":
				feed.mutate(ids);
				break;
			case "trip":
				router.push(tripHref(ids) as Route);
				break;
			default:
				setOpen({ act: "sellSeveral", ...sellable(picked) });
		}
	};
	const all = selection.page === "all";
	return (
		<RememberedList
			choices="favourite gender level rarity shiny sort species status unusual"
			className="block"
			go={go}
			linkedBy="q"
			name="my-pets"
		>
			<div className="space-y-6">
				<ListBar
					action={<RememberedReset />}
					filters={filterMenus(filters, set, speciesOf(pets))}
					noun="pets"
					onClear={clear}
					pills={[
						{
							label: "Favourites",
							on: filters.favourite,
							onChange: (favourite) => set({ favourite }),
						},
						{
							label: "Unusual",
							on: filters.unusual,
							onChange: (unusual) => set({ unusual }),
						},
						{
							label: "Shiny",
							on: filters.shiny,
							onChange: (shiny) => set({ shiny }),
						},
					]}
					search={{
						label: "Search your pets",
						max: MINE_SEARCH_MAX,
						onChange: (text) => set({ q: text.slice(0, MINE_SEARCH_MAX) }),
						placeholder: "Name or species",
						value: filters.q,
					}}
					shown={shown.length}
					sort={{
						...SORTS,
						onChange: (sort) => set({ sort: sort as MineFilters["sort"] }),
						value: filters.sort,
					}}
				/>
				<section aria-labelledby="my-pets-title" className="space-y-4">
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<h2
							className="font-display font-extrabold text-lg uppercase leading-none sm:text-xl"
							id="my-pets-title"
						>
							{listTitle(filters, whole)}
						</h2>
						<p className="mr-auto text-muted-foreground text-sm" role="status">
							{countLabel(shown.length, "pet")}
							{whole ? "" : " in this list"}
						</p>
						{pickable.length > 0 ? (
							<Button
								onClick={() => selection.setPage(!all)}
								size="sm"
								variant="outline"
							>
								{all
									? "Select none"
									: `Select all ${formatNumberFull(pickable.length)}`}
							</Button>
						) : null}
					</div>
					{note ? (
						<div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
							<p>{note}</p>
							{onRetry ? (
								<Button onClick={onRetry} size="sm" variant="outline">
									Retry
								</Button>
							) : null}
						</div>
					) : null}
					{shown.length === 0 ? (
						<NoMatch onClear={clear} title="No pet matches" />
					) : (
						<PetGrid
							card={(pet, priority) => (
								<MyPetCard
									hearting={hearting.has(pet.id)}
									line={statusLine(pet, now)}
									minor={minor}
									onAct={(what, id) => setOpen({ act: what, id })}
									onFavourite={({ favourite, id }) =>
										heart.mutate({ favourite: !favourite, ids: [id] })
									}
									pet={pet}
									priority={priority}
									selection={selection}
								/>
							)}
							pets={shown}
						/>
					)}
					<BulkActionBar
						actions={severalActions(picked, foods)}
						busy={feed.isPending || heart.isPending}
						noun="pet"
						onAction={act}
						selection={selection}
					/>
				</section>
			</div>
			{open ? (
				<MyPetsWindows
					foods={foods}
					onClose={() => setOpen(null)}
					onStarted={selection.clear}
					pets={atHome}
					window={open}
				/>
			) : null}
		</RememberedList>
	);
}

const NONE_AWAY: readonly AwayPet[] = [];

function Loaded({
	away,
	awayRead,
	foods,
	held,
	note,
	onRetry,
}: {
	away: readonly AwayPet[];
	/** False when the pets that are away could not be read. */
	awayRead: boolean;
	foods: readonly PetFoodStock[];
	held: readonly OwnPet[];
	note: string | null;
	onRetry?: () => void;
}) {
	const minor = useIsMinor();
	const pets = everyPet(held, away);
	const view = mineView(pets.length, awayRead);
	if (view === "unknown") {
		return null;
	}
	return view === "none" ? (
		<NoPets minor={minor} />
	) : (
		<PetList
			foods={foods}
			minor={minor}
			note={note}
			onRetry={onRetry}
			pets={pets}
			whole={awayRead && note === null}
		/>
	);
}

/**
 * My pets (#4585): the trips that are out, the eggs to hatch, then every pet the player owns, at home
 * or away, with all that can be done with one or with several.
 */
export function MyPets() {
	const held = useEveryOwnPet();
	const away = useAwayPets();
	return (
		<div className="space-y-6">
			<PetTrips />
			<EggKinds />
			{away.error && !away.data ? (
				<QueryError
					error={away.error}
					onRetry={() => away.refetch()}
					title="Couldn't load the pets that are away"
				/>
			) : null}
			{held.error && !held.data ? (
				<QueryError
					error={held.error}
					onRetry={() => held.refetch()}
					title="Couldn't load your pets"
				/>
			) : null}
			{held.data && !away.isPending ? (
				<Loaded
					away={away.data?.pets ?? NONE_AWAY}
					awayRead={away.data !== undefined}
					foods={held.data.foods}
					held={petChoices(held.data).map(({ own }) => own)}
					note={held.note}
					onRetry={held.restError ? () => held.refetchRest() : undefined}
				/>
			) : null}
			{!held.error && (!held.data || away.isPending) ? (
				<MyPetsSkeleton />
			) : null}
		</div>
	);
}
