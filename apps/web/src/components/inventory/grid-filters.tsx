"use client";

import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import { SearchIcon } from "lucide-react";

import {
	FacetSelect,
	FilterField,
	FilterPill,
} from "@/components/items/picker/facet-select";
import { CategoryChips } from "@/components/site/category-chips";
import { formatNumber } from "@/lib/format";

import { FilterSheetButton } from "./category-filter";
import { ANY, type GridFilters } from "./category-url";
import { INVENTORY_ORDERS } from "./constants";
import { countedCategories } from "./type-counts";
import type { InventoryFacets } from "./types";

interface ItemFiltersProps {
	/** What each filter would list; undefined until the first page is in. */
	facets: InventoryFacets | undefined;
	filters: GridFilters;
	onChange: (change: Partial<GridFilters>) => void;
}

/** Rarity and "Tradable only", the same controls as the item picker. */
function ItemFilters({
	facets,
	filters,
	inSheet = false,
	onChange,
}: ItemFiltersProps & { inSheet?: boolean }) {
	const mixed = facets && facets.locked > 0 && facets.tradable > 0;
	return (
		<>
			<FilterField label="Rarity" show={inSheet}>
				<div className={inSheet ? undefined : "w-40"}>
					<FacetSelect
						anyLabel="All rarities"
						facets={facets?.qualities ?? []}
						label="Rarity"
						onChange={(quality) => onChange({ quality })}
						value={filters.quality}
					/>
				</div>
			</FilterField>
			{mixed || filters.tradable ? (
				<FilterPill
					className={cn("shrink-0 text-xs", inSheet && "h-10 self-start px-4")}
					on={filters.tradable}
					onChange={(tradable) => onChange({ tradable })}
				>
					Tradable only
				</FilterPill>
			) : null}
		</>
	);
}

/**
 * Everything that narrows the inventory's grid: search, sort, rarity,
 * "Tradable only" and the item types with how many of each there are. On a
 * phone all but search and sort open in the filter drawer.
 */
export function InventoryFilters({
	categories,
	category,
	facets,
	filters,
	found,
	onCategory,
	onChange,
	view,
}: ItemFiltersProps & {
	/** Every category, "Any" first. */
	categories: readonly string[];
	category: string;
	/** Items the filters leave, once known. */
	found: number | undefined;
	onCategory: (category: string) => void;
	/** Chests and Cosmetics are lists of their own, without these filters. */
	view: "chests" | "cosmetics" | "grid";
}) {
	const chests = view === "chests";
	const types = { ...countedCategories(categories, facets), category };
	const itemFilters = { facets, filters, onChange };
	const active = [
		category !== ANY,
		view === "grid" && filters.quality,
		view === "grid" && filters.tradable,
	].filter(Boolean).length;
	return (
		<>
			<div className="mb-3 flex flex-wrap items-center gap-2">
				<div className={cn("relative min-w-56 flex-1", chests && "hidden")}>
					<SearchIcon className="absolute top-2 left-2.5 size-4 text-muted-foreground" />
					<Input
						aria-label="Search items"
						className="pl-8"
						onChange={(e) => onChange({ search: e.target.value })}
						placeholder="Search items…"
						value={filters.search}
					/>
				</div>
				<OptionSelect
					aria-label="Sort items"
					className={cn("w-48", chests && "hidden")}
					onValueChange={(v) => onChange({ order: Number(v) })}
					options={INVENTORY_ORDERS.map(([value, label]) => ({
						label,
						value: String(value),
					}))}
					placeholder="Sort"
					value={String(filters.order)}
				/>
				{view === "grid" ? (
					<div className="hidden items-center gap-2 md:flex">
						<ItemFilters {...itemFilters} />
					</div>
				) : null}
				<FilterSheetButton
					active={active}
					onClear={() => {
						onCategory(ANY);
						onChange({ quality: "", tradable: false });
					}}
					showLabel={
						view === "grid" && found !== undefined
							? `Show ${formatNumber(found)} ${found === 1 ? "item" : "items"}`
							: "Show items"
					}
				>
					{view === "grid" ? <ItemFilters {...itemFilters} inSheet /> : null}
					<FilterField label="Type" show>
						<CategoryChips
							{...types}
							className="flex"
							fold={false}
							onChange={onCategory}
						/>
					</FilterField>
				</FilterSheetButton>
			</div>
			<CategoryChips
				{...types}
				className="mb-5 hidden md:flex"
				onChange={onCategory}
			/>
		</>
	);
}
