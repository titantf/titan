"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { PopoverSheet } from "@hype/ui/components/popover-sheet";
import { SheetBody } from "@hype/ui/components/sheet-parts";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { XIcon } from "lucide-react";
import { useState } from "react";

import { ListBar } from "@/components/items/picker/list-bar";
import { RememberedReset } from "@/components/site/remembered-list";
import { ITEM_QUALITIES, qualityColor } from "@/lib/items";

import { type BoardFilters, type ItemRef, NO_FILTERS } from "./board-query";
import { ItemSearch } from "./item-search";
import type { TradePostSort } from "./types";

const SORTS: Record<TradePostSort, string> = {
	bumped: "Recently bumped",
	newest: "Newest",
};
const QUALITIES = ITEM_QUALITIES.map((value) => ({ value }));

/** A filter that holds one catalogue item: a button that opens the search, or the picked item with a clear button. */
function ItemFilter({
	label,
	value,
	onChange,
}: {
	label: string;
	value: ItemRef | null;
	onChange: (value: ItemRef | null) => void;
}) {
	const [open, setOpen] = useState(false);
	if (value) {
		return (
			<span className="inline-flex h-8 max-w-full items-center gap-1 rounded-lg bg-brand/15 pr-1 pl-2.5 text-sm">
				<span className="text-muted-foreground">{label}:</span>
				<span className="truncate font-medium">{value.label}</span>
				<Button
					aria-label={`Remove the filter ${label}: ${value.label}`}
					onClick={(event) => {
						keepFocusNear(event);
						onChange(null);
					}}
					size="icon-xs"
					type="button"
					variant="ghost"
				>
					<XIcon />
				</Button>
			</span>
		);
	}
	const search = (
		<ItemSearch
			label={`${label} this item`}
			onPick={(item) => {
				onChange({
					id: item.id,
					label: `${item.quality} ${plainText(item.name)}`,
				});
				setOpen(false);
			}}
		/>
	);
	return (
		<PopoverSheet
			align="start"
			className="w-72"
			label={`${label} an item`}
			onOpenChange={setOpen}
			open={open}
			title={`${label} an item`}
			trigger={<Button type="button" variant="secondary" />}
		>
			{(sheet) =>
				sheet ? <SheetBody className="px-4 pb-4">{search}</SheetBody> : search
			}
		</PopoverSheet>
	);
}

type SetFilters = (patch: Partial<BoardFilters>) => void;

/** The item a post has or wants, and what a link to the board asked for. */
function ItemFilters({
	filters,
	set,
}: {
	filters: BoardFilters;
	set: SetFilters;
}) {
	return (
		<div className="flex flex-wrap items-center gap-2">
			<ItemFilter
				label="Has"
				onChange={(has) => set({ has })}
				value={filters.has}
			/>
			<ItemFilter
				label="Wants"
				onChange={(wants) => set({ wants })}
				value={filters.wants}
			/>
			{filters.item ? (
				<ItemFilter
					label="With"
					onChange={(item) => set({ item })}
					value={filters.item}
				/>
			) : null}
			{filters.user ? (
				<ItemFilter
					label="Posted by"
					onChange={(user) => set({ user })}
					value={filters.user}
				/>
			) : null}
		</div>
	);
}

/**
 * The shared bar (#1771) over the board: item name, sort, rarity, the item a
 * post has or wants and "Posts I can fulfil" (signed in).
 */
export function BoardFilterBar({
	filters,
	onChange,
	signedIn,
}: {
	filters: BoardFilters;
	onChange: (next: BoardFilters) => void;
	signedIn: boolean;
}) {
	const set: SetFilters = (patch) => onChange({ ...filters, ...patch });
	const picked = [
		filters.has,
		filters.wants,
		filters.item,
		filters.user,
	].filter(Boolean);
	return (
		<ListBar
			action={<RememberedReset />}
			extra={() => <ItemFilters filters={filters} set={set} />}
			extraOn={picked.length}
			filters={[
				{
					anyLabel: "All rarities",
					colorOf: qualityColor,
					facets: QUALITIES,
					label: "Rarity",
					onChange: (quality) => set({ quality }),
					value: filters.quality,
				},
			]}
			noun="trade posts"
			onClear={() =>
				onChange({ ...NO_FILTERS, q: filters.q, sort: filters.sort })
			}
			pills={
				signedIn
					? [
							{
								label: "Posts I can fulfil",
								on: filters.fulfil,
								onChange: (fulfil) => set({ fulfil }),
							},
						]
					: []
			}
			search={{
				label: "Search by item name",
				onChange: (q) => set({ q }),
				placeholder: "Item name",
				value: filters.q,
			}}
			sort={{
				labels: SORTS,
				onChange: (sort) => set({ sort: sort as TradePostSort }),
				options: Object.keys(SORTS),
				value: filters.sort,
			}}
		/>
	);
}
