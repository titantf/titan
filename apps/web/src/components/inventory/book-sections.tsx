"use client";

import { qualityColor } from "@hype/contracts/items";
import { ListReset } from "@hype/ui/components/list-reset";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import {
	ListBar,
	type ListFilter,
	ListLine,
	NoMatch,
} from "@/components/items/picker/list-bar";
import { WishFilterChip } from "@/components/wishlist/book-wish-parts";
import { useBookWishes } from "@/components/wishlist/book-wishes-provider";
import type { CollectionView } from "@/config/collection-views";
import { formatNumberFull } from "@/lib/format";

import {
	BOOK_LISTS,
	BOOK_SORT_LABELS,
	BOOK_SORTS,
	BOOK_STATES,
	bookQualities,
	bookSections,
	bookStates,
	bookWeapons,
	differentItems,
	isBookFiltered,
	isWishedOver,
	PROFILE_BOOK_LISTS,
	WEAPONS_SECTION,
} from "./collection-filter";
import { SectionPanel, WeaponsPanel } from "./collection-panels";
import type { CollectionItem, CollectionSection } from "./types";

/** Found items open their sections by themselves up to this many tiles. */
const OPEN_MAX = 300;

/** What the states are called: the checklist is about owning, not slotting. */
const STATE_NAMES: Record<CollectionView, Readonly<Record<string, string>>> = {
	book: {
		available: "You can slot this",
		missing: "Missing",
		owned: "Slotted",
	},
	checklist: { missing: "Missing", owned: "Owned" },
};

const NO_FILTERS = { quality: "", section: "", state: "", wished: "" } as const;

const sum = <T,>(list: readonly T[], of: (one: T) => number): number =>
	list.reduce((total, one) => total + of(one), 0);

/**
 * What of the book is on your wishlist; `ids` is null when none of it is, and
 * `count` while the wishlist is not read.
 */
function useWished(sections: readonly CollectionSection[]) {
	const wishes = useBookWishes();
	const ids = wishes?.kind === "own" ? wishes.ids : null;
	return useMemo(() => {
		const count = ids
			? differentItems(sections).filter((item) => ids.has(item.itemId)).length
			: null;
		return { count, ids: count ? ids : null };
	}, [ids, sections]);
}

/** The choices of this page, the search, and what they leave to show. */
function useBook({
	canSlot,
	inProfile,
	sections,
	view,
	weapons,
}: {
	canSlot: boolean;
	inProfile: boolean;
	sections: CollectionSection[];
	view: CollectionView;
	weapons: CollectionItem[];
}) {
	const { changed, pending, reset, set, values } = useListMemory(
		(inProfile ? PROFILE_BOOK_LISTS : BOOK_LISTS)[view],
		useSearchParams()
	);
	const [search, setSearch] = useState("");
	const typed = useDeferredValue(search);
	const { quality, section: kept, sort } = values;
	// Only the owner's own book says what can be slotted.
	const state = values.state === "available" && !canSlot ? "" : values.state;
	// A section kept from an earlier visit counts only while the book has it.
	const known =
		kept === WEAPONS_SECTION
			? weapons.length > 0
			: sections.some((one) => one.key === kept);
	const section = known ? kept : "";
	const onList = useWished(sections);
	const wished = values.wished === "yes" ? onList.ids : null;
	const over = isWishedOver(values.wished, onList.count);
	useEffect(() => {
		if (over) {
			set({ wished: "" });
		}
	}, [over, set]);
	const query = useMemo(
		() => ({ quality, search: typed, section, sort, state, wished }),
		[quality, section, sort, state, typed, wished]
	);
	const found = useMemo(() => bookSections(sections, query), [query, sections]);
	const foundWeapons = useMemo(
		() => bookWeapons(weapons, query),
		[query, weapons]
	);
	const shownItems = useMemo(() => differentItems(found).length, [found]);
	return {
		changed: changed || search !== "",
		clear: () => {
			setSearch("");
			set(NO_FILTERS);
		},
		found,
		foundWeapons,
		onList: onList.count ?? 0,
		pending,
		query,
		reset: () => {
			setSearch("");
			reset();
		},
		search,
		set,
		setSearch,
		shown: sum(found, (one) => one.items.length),
		shownItems,
	};
}

type Book = ReturnType<typeof useBook>;

function sectionFilter(
	sections: readonly CollectionSection[],
	weapons: number,
	{ query, set }: Book
): ListFilter {
	const titles = new Map(sections.map((one) => [one.key, one.title]));
	const facets = sections.map((one) => ({ count: one.total, value: one.key }));
	if (weapons > 0) {
		titles.set(WEAPONS_SECTION, "Titan Weapons");
		facets.push({ count: weapons, value: WEAPONS_SECTION });
	}
	return {
		anyLabel: "All sections",
		display: (key) => titles.get(key) ?? key,
		facets,
		label: "Section",
		onChange: (key) => set({ section: key }),
		value: query.section,
	};
}

function stateFilter(
	sections: readonly CollectionSection[],
	{ canSlot, view }: { canSlot: boolean; view: CollectionView },
	{ query, set }: Book
): ListFilter {
	const names = STATE_NAMES[view];
	const counts = bookStates(sections);
	const states = BOOK_STATES.filter((one) => canSlot || one !== "available");
	return {
		anyLabel: view === "book" ? "Slotted or not" : "Owned or not",
		display: (state) => names[state] ?? state,
		facets: states.map((value) => ({ count: counts[value], value })),
		label: "Show",
		onChange: (value) =>
			set({ state: states.find((one) => one === value) ?? "" }),
		value: query.state,
	};
}

/**
 * The sections of the Collection Book or the Checklist, under the shared
 * search, filter and sort bar (#1771). A filter opens the sections it leaves
 * items in; the numbers on their headings stay those of the whole section.
 */
export function BookSections({
	canSlot,
	inProfile,
	onAutoSlot,
	onSlot,
	onTakeOut,
	sections,
	view,
	wanted,
	weapons,
}: {
	canSlot: boolean;
	/** On a profile's Collection tab. */
	inProfile: boolean;
	/** Opens Auto slot (#1772) with this section chosen. */
	onAutoSlot: (section: string) => void;
	onSlot: (item: CollectionItem) => void;
	onTakeOut: (item: CollectionItem) => void;
	sections: CollectionSection[];
	view: CollectionView;
	/** The item a link opens the book at (`?item=`, #1619). */
	wanted: string | null;
	weapons: CollectionItem[];
}) {
	const book = useBook({ canSlot, inProfile, sections, view, weapons });
	const { found, foundWeapons, query, set, shown, shownItems } = book;
	const qualities = useMemo(() => bookQualities(sections), [sections]);
	const total = useMemo(
		() => formatNumberFull(differentItems(sections).length),
		[sections]
	);
	const filtering = isBookFiltered(query);
	const tiles = shown + foundWeapons.length;
	const open = filtering && tiles <= OPEN_MAX;
	const opened = sections.find((one) =>
		one.items.some((item) => item.itemId === wanted)
	);

	return (
		<div className="space-y-3" {...book.pending}>
			<div className="space-y-2">
				<ListBar
					filters={[
						sectionFilter(sections, weapons.length, book),
						stateFilter(sections, { canSlot, view }, book),
						{
							anyLabel: "All rarities",
							colorOf: qualityColor,
							facets: qualities,
							label: "Rarity",
							onChange: (value) => set({ quality: value }),
							value: query.quality,
						},
					]}
					onClear={() => set(NO_FILTERS)}
					search={{
						label: "Search items",
						onChange: book.setSearch,
						placeholder: "Search name or rarity",
						value: book.search,
					}}
					shown={shownItems + foundWeapons.length}
					sort={{
						labels: BOOK_SORT_LABELS,
						onChange: (value) =>
							set({
								sort: BOOK_SORTS.find((one) => one === value) ?? "given",
							}),
						options: BOOK_SORTS,
						value: query.sort,
					}}
				/>
				<ListLine
					action={
						<>
							<ListReset changed={book.changed} onReset={book.reset} />
							<WishFilterChip
								count={book.onList}
								onChange={(on) => set({ wished: on ? "yes" : "" })}
								pressed={Boolean(query.wished)}
							/>
						</>
					}
					status={
						filtering
							? `${formatNumberFull(shownItems)} of ${total} items`
							: `${total} items`
					}
				/>
			</div>
			{found.map(({ items, section }) => (
				<SectionPanel
					canSlot={canSlot}
					filtering={filtering}
					items={items}
					key={`${section.key}-${open}`}
					onAutoSlot={() => onAutoSlot(section.key)}
					onSlot={onSlot}
					onTakeOut={onTakeOut}
					open={open}
					section={section}
					wanted={section === opened ? wanted : null}
				/>
			))}
			<WeaponsPanel
				items={foundWeapons}
				key={`weapons-${open}`}
				open={open}
				weapons={weapons}
			/>
			{tiles === 0 ? <NoMatch onClear={book.clear} /> : null}
		</div>
	);
}
