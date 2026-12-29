"use client";

import {
	WEAPON_SOURCES,
	type WeaponDexCard,
	type WeaponDexFoundResponse,
	type WeaponDexResponse,
} from "@hype/contracts/weapons/dex";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import {
	ListBar,
	type ListFilter,
	NoMatch,
} from "@/components/items/picker/list-bar";
import { sortList } from "@/components/items/picker/list-sort";
import { SPECIES_GRID } from "@/components/pets/petdex/species-card";
import { QueryError } from "@/components/site/query-state";
import {
	RememberedList,
	RememberedReset,
} from "@/components/site/remembered-list";
import { classTitle } from "@/components/tf2/classes";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { countLabel } from "@/lib/format";
import { qualityColor } from "@/lib/items";

import {
	carriedQuery,
	DEX_SLOTS,
	DEX_TIERS,
	isWeapondexFiltered,
	NO_WEAPON_FILTERS,
	parseWeaponFilters,
	SLOT_NAMES,
	SOURCE_NAMES,
	TIER_NAMES,
	WEAPON_CLASSES,
	WEAPON_SEARCH_MAX,
	WEAPON_SORTS,
	type WeaponFilters,
	weaponCardsFor,
	weapondexHref,
} from "./dex-list";
import { RobotFilters } from "./robot-filters";
import {
	useCarriedWeapons,
	useFoundWeapons,
	useWeaponList,
} from "./use-weapondex";
import { WeaponCard } from "./weapon-card";
import { WeaponProgress, WeaponSignIn } from "./weapon-progress";
import { WeapondexSkeleton } from "./weapondex-skeleton";

const NONE: readonly WeaponDexCard[] = [];
const SORTS = sortList(WEAPON_SORTS);

type Names = Readonly<Record<string, string>>;
type SetFilters = (patch: Partial<WeaponFilters>) => void;

const CLASS_NAMES: Names = Object.fromEntries(
	WEAPON_CLASSES.map((cls) => [cls, classTitle(cls)])
);
const FOUND_NAMES: Names = { no: "Not found yet", yes: "Found" };

/** A menu of `ListBar`; it only has values its own list knows. */
const menuOf = <K extends "cls" | "found" | "slot" | "source" | "tier">(
	key: K,
	{
		names,
		values,
		...menu
	}: Pick<ListFilter, "anyLabel" | "label"> &
		Pick<ListFilter, "colorOf"> & { names: Names; values: readonly string[] },
	filters: WeaponFilters,
	set: SetFilters
): ListFilter => ({
	...menu,
	display: (value) => names[value] ?? value,
	facets: values.map((value) => ({ value })),
	onChange: (value) => set({ [key]: value } as Partial<WeaponFilters>),
	value: filters[key],
});

function filterMenus(
	filters: WeaponFilters,
	set: SetFilters,
	signedIn: boolean
): ListFilter[] {
	const menus = [
		menuOf(
			"cls",
			{
				anyLabel: "All classes",
				label: "Class",
				names: CLASS_NAMES,
				values: WEAPON_CLASSES,
			},
			filters,
			set
		),
		menuOf(
			"slot",
			{
				anyLabel: "All slots",
				label: "Slot",
				names: SLOT_NAMES,
				values: DEX_SLOTS,
			},
			filters,
			set
		),
		menuOf(
			"tier",
			{
				anyLabel: "All tiers",
				colorOf: (value) =>
					value === "base"
						? null
						: qualityColor(TIER_NAMES[value as keyof typeof TIER_NAMES]),
				label: "Tier",
				names: TIER_NAMES,
				values: DEX_TIERS,
			},
			filters,
			set
		),
		menuOf(
			"source",
			{
				anyLabel: "From anywhere",
				label: "Comes from",
				names: SOURCE_NAMES,
				values: WEAPON_SOURCES,
			},
			filters,
			set
		),
	];
	if (signedIn) {
		menus.unshift(
			menuOf(
				"found",
				{
					anyLabel: "Found or not",
					label: "Found",
					names: FOUND_NAMES,
					values: ["yes", "no"],
				},
				filters,
				set
			)
		);
	}
	return menus;
}

/** The cards, or why there are none. */
function Cards({
	mine,
	onClear,
	shown,
}: {
	mine: ReadonlySet<number> | null;
	onClear: () => void;
	shown: readonly WeaponDexCard[];
}) {
	return shown.length === 0 ? (
		<NoMatch onClear={onClear} title="No weapon matches" />
	) : (
		<ul className={SPECIES_GRID}>
			{shown.map((weapon) => (
				<li className="flex" key={weapon.id}>
					<WeaponCard found={mine?.has(weapon.id)} weapon={weapon} />
				</li>
			))}
		</ul>
	);
}

/** The viewer's own progress, or the way to it. */
function Own({
	cards,
	mine,
	own,
	signedIn,
}: {
	cards: readonly WeaponDexCard[];
	mine: ReadonlySet<number> | null;
	own: ReturnType<typeof useFoundWeapons>;
	signedIn: boolean;
}) {
	if (!signedIn) {
		return <WeaponSignIn />;
	}
	if (mine) {
		return cards.length > 0 ? (
			<WeaponProgress cards={cards} mine={mine} />
		) : null;
	}
	return own.error ? (
		<QueryError
			error={own.error}
			onRetry={() => own.refetch()}
			title="Couldn't load the weapons you have found"
		/>
	) : null;
}

const idsOf = (answer: { ids: number[] } | undefined) =>
	answer ? new Set(answer.ids) : null;

/**
 * The Weapondex (#4586): the viewer's own progress, then every weapon once.
 * All cards are on the page, so the search and the filters answer at once;
 * only a map, mission or robot asks the server which weapons are carried. The
 * address follows, and the choices are kept (#1623).
 */
export function Weapondex({
	found,
	list: initialList,
	signedIn,
}: {
	/** What the viewer has found, when the server could read it. */
	found?: WeaponDexFoundResponse | undefined;
	/** Every weapon, when the server could read them. */
	list?: WeaponDexResponse | undefined;
	signedIn: boolean;
}) {
	// Not from the server: Back brings the page as it was first sent, while
	// the address has the choices made since.
	const params = useSearchParams();
	const [filters, setFilters] = useState(() =>
		parseWeaponFilters(Object.fromEntries(params))
	);
	const list = useWeaponList(initialList);
	const own = useFoundWeapons(signedIn, found);
	const robots = useCarriedWeapons(filters);
	const mine = useMemo(
		() => (signedIn ? idsOf(own.data) : null),
		[own.data, signedIn]
	);
	const byRobots = carriedQuery(filters) !== null;
	const carried = useMemo(
		() => (byRobots ? idsOf(robots.data) : null),
		[byRobots, robots.data]
	);

	// The address waits for a pause in typing; the list does not.
	const q = useDebouncedValue(filters.q, 300);
	const href = weapondexHref({ ...filters, q });
	useEffect(() => {
		window.history.replaceState(null, "", href);
	}, [href]);

	/** Shows the saved filters and order, or the default ones. */
	const open = (address: string) => {
		const asked = new URL(address, window.location.origin).searchParams;
		setFilters(parseWeaponFilters(Object.fromEntries(asked)));
	};
	const set: SetFilters = (patch) =>
		setFilters((before) => ({ ...before, ...patch }));
	const clear = () => setFilters({ ...NO_WEAPON_FILTERS, sort: filters.sort });

	const cards = list.data?.weapons ?? NONE;
	// What the list still waits for: all weapons, or those of the robots.
	const waits = [list, ...(byRobots ? [robots] : [])].find(
		({ data }) => data === undefined
	);
	const shown = waits
		? undefined
		: weaponCardsFor(cards, filters, { carried, mine });

	return (
		<RememberedList
			choices="class found map mission robot slot sort source tier"
			className="block"
			go={open}
			linkedBy="q"
			name="weapondex"
		>
			<div className="space-y-6">
				<Own cards={cards} mine={mine} own={own} signedIn={signedIn} />
				<ListBar
					action={<RememberedReset />}
					extra={(inDrawer) => (
						<RobotFilters filters={filters} inDrawer={inDrawer} set={set} />
					)}
					extraOn={
						[filters.map, filters.mission, filters.robot].filter(Boolean).length
					}
					filters={filterMenus(filters, set, signedIn)}
					noun="weapons"
					onClear={clear}
					search={{
						label: "Search the Weapondex",
						max: WEAPON_SEARCH_MAX,
						onChange: (text) => set({ q: text.slice(0, WEAPON_SEARCH_MAX) }),
						placeholder: "Name or number",
						value: filters.q,
					}}
					shown={shown?.length}
					sort={{
						...SORTS,
						onChange: (sort) => set({ sort: sort as WeaponFilters["sort"] }),
						value: filters.sort,
					}}
				/>
				<section aria-labelledby="weapondex-list-title" className="space-y-4">
					<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
						<h2
							className="font-display font-extrabold text-lg uppercase leading-none sm:text-xl"
							id="weapondex-list-title"
						>
							{isWeapondexFiltered(filters) ? "Results" : "All weapons"}
						</h2>
						<p className="text-muted-foreground text-sm" role="status">
							{shown ? countLabel(shown.length, "weapon") : null}
						</p>
					</div>
					{waits?.error ? (
						<QueryError
							error={waits.error}
							onRetry={() => waits.refetch()}
							title="Couldn't load the weapons"
						/>
					) : null}
					{waits && !waits.error ? <WeapondexSkeleton /> : null}
					{shown ? <Cards mine={mine} onClear={clear} shown={shown} /> : null}
				</section>
			</div>
		</RememberedList>
	);
}
