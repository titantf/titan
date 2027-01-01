"use client";

// Items from a whole catalogue, picked with the site's shared item picker
// (#937). The picker searches the server from `minSearch` letters on. The
// dialog alone (`CatalogPickerDialog`) suits a feature with its own button
// or a list of picks; `CatalogPick` adds a label and a button for a form
// that names one item (a Chemistry Set's target).

import type { ItemDef } from "@hype/contracts/inventory";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { SearchIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";

import type {
	ItemPickerDialog as ItemPickerDialogType,
	PickerItem,
} from "./item-picker";

/* The picker's grid and filters are a chunk of their own, loaded on first open. */
const ItemPickerDialog = dynamic(
	() => import("./item-picker").then((m) => m.ItemPickerDialog),
	{ ssr: false }
) as typeof ItemPickerDialogType;

type Found<T> = PickerItem & { source: T };

/** The fields of a catalogue item the picker reads. */
export type CatalogDef = Pick<
	ItemDef,
	"function" | "image" | "itemId" | "name" | "price" | "quality" | "type"
>;

/** A catalogue item as a picker item (its shop price is the value). */
export function fromDef(item: CatalogDef): PickerItem {
	return {
		function: item.function,
		id: item.itemId,
		image: item.image,
		itemId: item.itemId,
		name: item.name,
		quality: item.quality,
		type: item.type,
		valueCents: item.price > 0 ? item.price : null,
	};
}

export interface CatalogPickerDialogProps<T> {
	/** Under the title in the picker. */
	description: string;
	/** Left of Done: "3 of 16 picked". */
	footer?: ReactNode;
	/** A line under each name in the picker. */
	meta?: (item: T) => ReactNode;
	/** The server answers from this many letters on. */
	minSearch: number;
	/**
	 * The most items one search answers with, the closest names first: at this
	 * many there can be more.
	 */
	mostFound?: number;
	onOpenChange: (open: boolean) => void;
	/** Tap on an item: pick it, or drop it when it is picked. */
	onToggle: (item: T) => void;
	open: boolean;
	/** Ids (as `toItem` gives them) picked so far. */
	picked: readonly string[];
	/** The picked items, listed even when the search does not find them. */
	pickedItems?: readonly T[];
	/** The cache key of one search. */
	queryKey: (q: string) => readonly unknown[];
	/** The server search. */
	search: (q: string) => Promise<readonly T[]>;
	title: string;
	toItem: (item: T) => PickerItem;
}

const NONE: readonly never[] = [];

/** The picked items the search did not find, then what it found. */
function listed<T>(
	found: readonly T[],
	pickedItems: readonly T[],
	toItem: (item: T) => PickerItem
): Found<T>[] {
	const shown = found.map((source) => ({ ...toItem(source), source }));
	const ids = new Set(shown.map((item) => item.id));
	const kept = pickedItems
		.map((source) => ({ ...toItem(source), source }))
		.filter((item) => !ids.has(item.id));
	return [...kept, ...shown];
}

export function CatalogPickerDialog<T>({
	description,
	footer,
	meta,
	minSearch,
	mostFound,
	onOpenChange,
	onToggle,
	open,
	picked,
	pickedItems = NONE,
	queryKey,
	search,
	title,
	toItem,
}: CatalogPickerDialogProps<T>) {
	const [q, setQ] = useState("");
	const mounted = useOpenedOnce(open);
	// Each opening starts with an empty search box, so drop the old results.
	useEffect(() => {
		if (!open) {
			setQ("");
		}
	}, [open]);
	const searching = q.length >= minSearch;
	const results = useQuery({
		enabled: open && searching,
		queryFn: () => search(q),
		queryKey: queryKey(q),
		staleTime: 30_000,
	});
	const found = searching ? results.data : NONE;
	const items = useMemo(
		() => (found ? listed(found, pickedItems, toItem) : undefined),
		[found, pickedItems, toItem]
	);
	const hint = `Type at least ${minSearch} letters of the name.`;
	const emptyText = searching ? "No item matches." : hint;
	const cut = mostFound !== undefined && (found?.length ?? 0) >= mostFound;
	let note: string | null = null;
	if (q && !searching) {
		note = hint;
	} else if (cut) {
		note = "These are the closest names. Type more of the name to see others.";
	}
	if (!mounted) {
		return null;
	}
	return (
		<ItemPickerDialog
			// "scattergun" finds the plain one first, not "Australium Scattergun".
			defaultSort={mostFound === undefined ? "name" : "given"}
			description={description}
			empty={<p className="text-muted-foreground text-sm">{emptyText}</p>}
			error={results.error}
			errorTitle="Couldn't search the items"
			footer={footer}
			items={items}
			loading={searching && results.isPending}
			meta={meta ? (item) => meta(item.source) : undefined}
			onOpenChange={onOpenChange}
			onRetry={() => results.refetch()}
			onSearch={setQ}
			onToggle={(item) => onToggle(item.source)}
			open={open}
			picked={picked}
			title={title}
			toolbar={
				note ? (
					<p className="text-muted-foreground text-xs" role="status">
						{note}
					</p>
				) : null
			}
		/>
	);
}

export type CatalogPickProps<T> = Omit<
	CatalogPickerDialogProps<T>,
	"onOpenChange" | "onToggle" | "open" | "picked" | "pickedItems"
> & {
	/** Id of the open button (a form's label or error can point here). */
	id: string;
	label: ReactNode;
	onPick: (item: T) => void;
	/** What is picked now, said next to the button (or null). */
	summary?: ReactNode;
	value: T | null;
};

/** A label, a button that opens the picker, and what is picked. */
export function CatalogPick<T>({
	id,
	label,
	onPick,
	summary,
	value,
	...props
}: CatalogPickProps<T>) {
	const [open, setOpen] = useState(false);
	const { toItem } = props;
	const picked = useMemo(
		() => (value ? [toItem(value).id] : []),
		[value, toItem]
	);
	// What is picked stays listed (and under "Picked") before any search.
	const pickedItems = useMemo(() => (value ? [value] : []), [value]);
	return (
		<div className="space-y-2">
			<Label htmlFor={id} id={`${id}-label`}>
				{label}
			</Label>
			{/* The label alone would hide the button's own words from its name. */}
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<Button
					aria-labelledby={`${id}-label ${id}-words`}
					id={id}
					onClick={() => setOpen(true)}
					type="button"
					variant="secondary"
				>
					<SearchIcon aria-hidden="true" />
					<span id={`${id}-words`}>
						{value ? "Change item" : "Pick an item"}
					</span>
				</Button>
				{summary}
			</div>
			<CatalogPickerDialog
				{...props}
				onOpenChange={setOpen}
				onToggle={(item) => {
					onPick(item);
					setOpen(false);
				}}
				open={open}
				picked={picked}
				pickedItems={pickedItems}
			/>
		</div>
	);
}
