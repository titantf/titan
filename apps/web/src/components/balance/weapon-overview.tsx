"use client";

// Every weapon of a balance list with its live stats, below the votes
// (#1785): one bar to search, sort and filter it, and a card for each (#1870).
import { type BalanceListId, isBanList } from "@hype/contracts/balance/lists";
import { filterByWords } from "@hype/contracts/search-words";
import { ListReset } from "@hype/ui/components/list-reset";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { defineList, flag, oneOf, word } from "@hype/ui/lib/list-memory";
import { useDeferredValue, useMemo } from "react";

import { ListBar, ListLine, NoMatch } from "@/components/items/picker/list-bar";
import { RevealEnd, useReveal } from "@/components/site/reveal-end";
import { CLASSES } from "@/components/tf2/classes";
import type { OverviewWeapon } from "@/lib/balance/overview";
import { countLabel } from "@/lib/format";

import { isVoted, OverviewCard, openVotes } from "./overview-card";

const PAGE = 48;
/** All of them, as it is saved; the bar writes it as "". */
const ANY = "any";
const SEARCH_MAX = 80;

const CLASS_NAMES = new Map<string, string>(
	CLASSES.map(({ id, name }) => [id, name])
);
const SLOT_NAMES = new Map([
	["primary", "Primary"],
	["secondary", "Secondary"],
	["melee", "Melee"],
	["other", "Other"],
]);

const SORTS = ["votes", "name", "stats"] as const;
type Sort = (typeof SORTS)[number];
const SORT_LABELS: Record<Sort, string> = {
	name: "Name, A to Z",
	stats: "Most changed first",
	votes: "Open votes first",
};

const OVERVIEW_LIST = defineList("balance-weapons", {
	class: oneOf([ANY, ...CLASS_NAMES.keys()], ANY),
	search: word(),
	slot: oneOf([ANY, ...SLOT_NAMES.keys()], ANY),
	sort: oneOf<Sort>(SORTS, "votes"),
	voted: flag(),
});

const facetsOf = (names: ReadonlyMap<string, string>) =>
	[...names.keys()].map((value) => ({ value }));
const CLASS_FACETS = facetsOf(CLASS_NAMES);
const SLOT_FACETS = facetsOf(SLOT_NAMES);

const textOf = ({ name, search, stats }: OverviewWeapon) =>
	[name, ...stats.map(({ text }) => text), search].join(" ");

/** Whether it is a weapon of the class in that slot. */
const fitsIn = (weapon: OverviewWeapon, cls: string, slot: string) =>
	weapon.fits.some((fit) => {
		const [itsClass, itsSlot] = fit.split(" ");
		return (
			(cls === ANY || cls === itsClass) && (slot === ANY || slot === itsSlot)
		);
	});

const byName = (a: OverviewWeapon, b: OverviewWeapon) =>
	a.name.localeCompare(b.name, "en");

const COMPARE: Record<Sort, (a: OverviewWeapon, b: OverviewWeapon) => number> =
	{
		name: byName,
		stats: (a, b) => b.stats.length - a.stats.length || byName(a, b),
		votes: (a, b) => openVotes(b).length - openVotes(a).length || byName(a, b),
	};

export function WeaponOverview({
	list,
	weapons,
}: {
	list: BalanceListId;
	weapons: readonly OverviewWeapon[];
}) {
	const bans = isBanList(list);
	const { changed, pending, reset, set, values } = useListMemory(OVERVIEW_LIST);
	const query = useDeferredValue(values.search);
	const sorted = useMemo(
		() => weapons.toSorted(COMPARE[values.sort]),
		[weapons, values.sort]
	);
	const shown = filterByWords(sorted, query, textOf).filter(
		(weapon) =>
			(!values.voted || isVoted(weapon)) &&
			fitsIn(weapon, values.class, values.slot)
	);
	const reveal = useReveal(
		shown.length,
		PAGE,
		[query, values.class, values.slot, values.voted, values.sort].join("|")
	);
	const byVotes = weapons.filter(isVoted).length;
	const clear = () => set({ class: ANY, search: "", slot: ANY, voted: false });
	const all = countLabel(weapons.length, "weapon");
	return (
		<section aria-labelledby="weapons" className="mt-10 space-y-4">
			<h2 className="scroll-mt-20 font-semibold text-xl" id="weapons">
				{bans ? "Banned or allowed now" : "Every weapon and its stats now"}
			</h2>
			<div className="space-y-2" {...pending}>
				<ListBar
					action={<ListReset changed={changed} onReset={reset} />}
					filters={[
						{
							anyLabel: "All classes",
							display: (value) => CLASS_NAMES.get(value) ?? value,
							facets: CLASS_FACETS,
							label: "Class",
							onChange: (value) => set({ class: value || ANY }),
							value: values.class === ANY ? "" : values.class,
						},
						{
							anyLabel: "All slots",
							display: (value) => SLOT_NAMES.get(value) ?? value,
							facets: SLOT_FACETS,
							label: "Slot",
							onChange: (value) => set({ slot: value || ANY }),
							value: values.slot === ANY ? "" : values.slot,
						},
					]}
					noun="weapons"
					onClear={clear}
					pills={[
						{
							label: "Changed by votes",
							on: values.voted,
							onChange: (on) => set({ voted: on }),
						},
					]}
					search={{
						label: "Search weapons",
						onChange: (next) => set({ search: next.slice(0, SEARCH_MAX) }),
						placeholder: bans ? "Weapon, or banned" : "Weapon or stat",
						value: values.search,
					}}
					shown={shown.length}
					sort={{
						labels: bans
							? { ...SORT_LABELS, stats: "Banned first" }
							: SORT_LABELS,
						onChange: (next) => set({ sort: next as Sort }),
						options: SORTS,
						value: values.sort,
					}}
				/>
				<ListLine
					status={
						shown.length === weapons.length ? all : `${shown.length} of ${all}`
					}
				/>
			</div>
			<div className="space-y-4" {...pending}>
				{shown.length === 0 ? (
					<NoMatch
						onClear={clear}
						title={
							values.voted && byVotes === 0
								? "No vote has changed a weapon of this list yet"
								: "No weapon matches"
						}
					/>
				) : (
					<ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
						{shown.slice(0, reveal.shown).map((weapon) => (
							<OverviewCard key={weapon.id} list={list} weapon={weapon} />
						))}
					</ul>
				)}
				<RevealEnd noun="weapons" reveal={reveal} />
			</div>
		</section>
	);
}
