"use client";

import {
	filterBaseType,
	kindFilter,
	kindOfFilter,
	kindsOfType,
} from "@hype/contracts/item-type-filter";
import { qualityColor } from "@hype/contracts/items";
import { PET_ITEM_TYPE } from "@hype/contracts/pets";
import { PET_GENDER_LABELS, type PetGender } from "@hype/contracts/pets/gender";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { useId } from "react";
import { SiteKindChips } from "@/components/commerce/site-shop-shelf";
import { FilterField } from "@/components/items/picker/facet-select";
import {
	ListBar,
	type ListFilter,
	type ListPill,
} from "@/components/items/picker/list-bar";
import { sortList } from "@/components/items/picker/list-sort";
import { CategoryChips } from "@/components/site/category-chips";
import { RememberedReset } from "@/components/site/remembered-list";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";

import { ANY, type GridFilters } from "./category-url";
import { INVENTORY_ORDERS, STRONGEST_PETS } from "./constants";
import { useGroupItems, writeGroupItems } from "./group-items";
import { countedCategories } from "./type-counts";
import type { InventoryFacets } from "./types";

const SORTS = sortList(
	INVENTORY_ORDERS.map(([value, label]) => ({ label, value: String(value) }))
);

/** The sorts there is a use for: the one for pets needs a pet. */
const sortsFor = (facets: InventoryFacets | undefined, order: number) =>
	order === STRONGEST_PETS ||
	facets?.types.some(({ value }) => value === PET_ITEM_TYPE)
		? SORTS.options
		: SORTS.options.filter((value) => value !== String(STRONGEST_PETS));

const BOOK_NAMES: Record<string, string> = {
	in: "In your book",
	missing: "Not in your book yet",
};

const bookFacets = (book: InventoryFacets["book"]) =>
	book
		? [
				{ count: book.in, value: "in" },
				{ count: book.missing, value: "missing" },
			]
		: [];

const BROKEN_NAMES: Record<string, string> = {
	hide: "Hide broken",
	only: "Only broken",
};

const genderFacets = (genders: InventoryFacets["genders"]) =>
	genders
		? [
				{ count: genders.female, value: "female" },
				{ count: genders.male, value: "male" },
			]
		: [];

interface ItemFiltersProps {
	/** What each filter would list; undefined until the first page is in. */
	facets: InventoryFacets | undefined;
	filters: GridFilters;
	onChange: (change: Partial<GridFilters>) => void;
}

/**
 * Rarity, and where the server counted them the collection book, broken
 * weapons (#1599), the maps the kept weapons dropped on (#1652) and the
 * genders of the pets (#2017).
 */
function itemFilters(
	{ facets, filters, onChange }: ItemFiltersProps,
	t: Translate
): ListFilter[] {
	const shown: ListFilter[] = [
		{
			anyLabel: t("All rarities"),
			colorOf: qualityColor,
			facets: facets?.qualities ?? [],
			label: t("Rarity"),
			onChange: (quality) => onChange({ quality }),
			value: filters.quality,
		},
	];
	if (facets?.book || filters.book) {
		shown.push({
			anyLabel: t("In the book or not"),
			display: (value) => t(BOOK_NAMES[value] ?? value),
			facets: bookFacets(facets?.book),
			label: t("Collection book"),
			onChange: (book) => onChange({ book: book as GridFilters["book"] }),
			value: filters.book,
		});
	}
	if (facets?.broken || filters.broken) {
		shown.push({
			anyLabel: t("Broken and working"),
			display: (value) => t(BROKEN_NAMES[value] ?? value),
			facets: [
				{ value: "hide" },
				{ count: facets?.broken ?? 0, value: "only" },
			],
			label: t("Broken weapons"),
			onChange: (broken) =>
				onChange({ broken: broken as GridFilters["broken"] }),
			value: filters.broken,
		});
	}
	if (facets?.maps || filters.map) {
		shown.push({
			anyLabel: t("All maps"),
			facets: facets?.maps ?? [],
			label: t("Kept on map"),
			onChange: (map) => onChange({ map }),
			value: filters.map,
		});
	}
	if (facets?.genders || filters.gender) {
		shown.push({
			anyLabel: t("Any gender"),
			display: (value) => t(PET_GENDER_LABELS[value as PetGender].word),
			facets: genderFacets(facets?.genders),
			label: t("Pet gender"),
			onChange: (gender) =>
				onChange({ gender: gender as GridFilters["gender"] }),
			value: filters.gender,
		});
	}
	return shown;
}

/** "Tradable only", "Unusual only" and "Shiny only", where they would change the list. */
function itemPills(
	{ facets, filters, onChange }: ItemFiltersProps,
	t: Translate
): ListPill[] {
	const mixed = facets && facets.locked > 0 && facets.tradable > 0;
	const pills: ListPill[] = [];
	if (mixed || filters.tradable) {
		pills.push({
			label: t("Tradable only"),
			on: filters.tradable,
			onChange: (tradable) => onChange({ tradable }),
		});
	}
	if (facets?.unusual || filters.unusual) {
		pills.push({
			label: t("Unusual only"),
			on: filters.unusual,
			onChange: (unusual) => onChange({ unusual }),
		});
	}
	if (facets?.shiny || filters.shiny) {
		pills.push({
			label: t("Shiny only"),
			on: filters.shiny,
			onChange: (shiny) => onChange({ shiny }),
		});
	}
	return pills;
}

/** One tile per item, with how many (#1624); this browser remembers it. */
function GroupSwitch({ inDrawer }: { inDrawer: boolean }) {
	const t = useT();
	const id = useId();
	const on = useGroupItems();
	return (
		<div
			className={cn(
				"flex shrink-0 items-center gap-2",
				inDrawer && "h-10 justify-between"
			)}
		>
			<label
				className={cn(
					"cursor-pointer font-medium text-xs",
					inDrawer && "text-sm"
				)}
				htmlFor={id}
			>
				{t("Group same items")}
			</label>
			<Switch checked={on} id={id} onCheckedChange={writeGroupItems} />
		</div>
	);
}

/** The kinds of the chosen type there are items of, and the chosen one. */
function TypeKinds({
	category,
	facets,
	onCategory,
}: {
	category: string;
	facets: InventoryFacets | undefined;
	onCategory: (category: string) => void;
}) {
	const type = filterBaseType(category);
	const chosen = kindOfFilter(category)?.id ?? null;
	const found = new Set(facets?.types.map(({ value }) => value));
	const groups = kindsOfType(type)
		.filter(({ id }) => id === chosen || found.has(kindFilter(id, type)))
		.map(({ id, plural }) => ({ id, label: plural }));
	return groups.length > 0 ? (
		<SiteKindChips
			group={chosen}
			groups={groups}
			onGroup={(kind) => onCategory(kind ? kindFilter(kind, type) : type)}
			wrap
		/>
	) : null;
}

/**
 * Everything that narrows the inventory's grid: the shared bar (#1771) and
 * under it the item types with how many of each there are, and the kinds of
 * the chosen type (site looks, consumables). On a phone the types are in the
 * bar's drawer.
 */
export function InventoryFilters({
	categories,
	category,
	facets,
	filters,
	found,
	groups,
	onCategory,
	onChange,
	view,
}: ItemFiltersProps & {
	/** Every category, "Any" first. */
	categories: readonly string[];
	category: string;
	/** Items the filters leave, once known. */
	found: number | undefined;
	/** The grid can show one tile per item: "Group same items". */
	groups: boolean;
	onCategory: (category: string) => void;
	/** Chests are a list of their own, without these filters. */
	view: "chests" | "grid";
}) {
	const t = useT();
	const grid = view === "grid";
	const types = {
		...countedCategories(categories, facets),
		category: filterBaseType(category),
	};
	const kinds = (
		<TypeKinds category={category} facets={facets} onCategory={onCategory} />
	);
	const item = { facets, filters, onChange };
	return (
		<>
			<ListBar
				action={<RememberedReset />}
				className={cn("mb-3", !grid && "md:hidden")}
				extra={(inDrawer) => (
					<>
						{groups ? <GroupSwitch inDrawer={inDrawer} /> : null}
						{inDrawer ? (
							<FilterField label={t("Type")} show>
								<CategoryChips
									{...types}
									className="flex"
									fold={false}
									onChange={onCategory}
								/>
								{kinds}
							</FilterField>
						) : null}
					</>
				)}
				extraOn={category === ANY ? 0 : 1}
				filters={grid ? itemFilters(item, t) : []}
				onClear={() => {
					onCategory(ANY);
					onChange({
						book: "",
						broken: "",
						gender: "",
						map: "",
						quality: "",
						shiny: false,
						tradable: false,
						unusual: false,
					});
				}}
				pills={grid ? itemPills(item, t) : []}
				search={
					grid
						? {
								onChange: (search) => onChange({ search }),
								placeholder: t("Search name or type"),
								value: filters.search,
							}
						: undefined
				}
				shown={grid ? found : undefined}
				sort={
					grid
						? {
								labels: Object.fromEntries(
									Object.entries(SORTS.labels).map(([order, label]) => [
										order,
										t(label),
									])
								),
								onChange: (order) => onChange({ order: Number(order) }),
								options: sortsFor(facets, filters.order),
								value: String(filters.order),
							}
						: undefined
				}
			/>
			<div className="mb-5 hidden gap-3 md:grid">
				<CategoryChips {...types} className="flex" onChange={onCategory} />
				{kinds}
			</div>
		</>
	);
}
