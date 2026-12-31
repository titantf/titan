"use client";

// The goods of a new supply offer: the items picked so far, each with how
// many copies one order delivers, and the site's shared item picker (#937)
// to add more. The picker searches the store on the server (3+ letters),
// which lists only what this staff member may sell.

import type { SupplyItemSearch } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon, XIcon } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { ItemTile } from "@/components/items/item-tile";
import {
	ItemPickerDialog,
	type PickerItem,
} from "@/components/items/picker/item-picker";
import { api } from "@/lib/api-client";

import type { OfferLine } from "./offer-draft";

/** The store search answers from this many letters on. */
const MIN_SEARCH = 3;
/** The most items one store search returns (the server's cap). */
const MAX_RESULTS = 30;

type StoreItem = SupplyItemSearch["items"][number];

const NONE: StoreItem[] = [];

function LineRow({
	line,
	maxQuantity,
	onQuantity,
	onRemove,
}: {
	line: OfferLine;
	maxQuantity: number;
	onQuantity: (quantity: number) => void;
	onRemove: () => void;
}) {
	const qtyId = useId();
	return (
		<li className="flex items-center gap-2 rounded-lg bg-tint p-1.5">
			<ItemTile className="bg-background" item={line} size={36} />
			<span className="min-w-0 flex-1 truncate text-sm">
				{line.name}
				<span className="text-muted-foreground"> {line.quality}</span>
			</span>
			<Label className="sr-only" htmlFor={qtyId}>
				Copies of {line.name}
			</Label>
			<Input
				className="w-16 tabular-nums"
				id={qtyId}
				max={maxQuantity}
				min={1}
				// 0 is an empty box: `required` stops the form until it has a number.
				onChange={(e) => onQuantity(Number(e.target.value) || 0)}
				required
				type="number"
				value={line.quantity || ""}
			/>
			<Button
				aria-label={`Remove ${line.name}`}
				onClick={onRemove}
				size="icon-sm"
				type="button"
				variant="ghost"
			>
				<XIcon />
			</Button>
		</li>
	);
}

/** What the search found, said under the search box. */
function searchNote(search: string, found: StoreItem[] | undefined): string {
	if (search.length < MIN_SEARCH) {
		return `Type at least ${MIN_SEARCH} letters to search the store.`;
	}
	if (!found) {
		return "";
	}
	if (found.length === 0) {
		return "No item you may sell matches.";
	}
	return found.length >= MAX_RESULTS
		? `Showing the first ${MAX_RESULTS} matches. Type more of the name.`
		: "";
}

/** The picked lines as picker items, then the store items found. */
function pickerItems(lines: OfferLine[], found: StoreItem[]): PickerItem[] {
	const ids = new Set(found.map((item) => item.id));
	const picked = lines
		.filter((line) => !ids.has(line.id))
		.map(({ id, image, name, quality, type }) => ({
			id,
			image,
			name,
			quality,
			type,
		}));
	return [...picked, ...found];
}

/**
 * The offer's items: add each once from the picker and set how many copies
 * one order delivers.
 */
export function OfferItems({
	lines,
	onChange,
	maxQuantity,
	maxLines,
	errorId,
}: {
	lines: OfferLine[];
	onChange: (lines: OfferLine[]) => void;
	maxQuantity: number;
	maxLines: number;
	/** Id of the add button (the form's error for "no items" points here). */
	errorId: string;
}) {
	const [open, setOpen] = useState(false);
	const [hint, setHint] = useState("");
	const [q, setQ] = useState("");
	const searching = q.length >= MIN_SEARCH;
	const search = useQuery({
		enabled: searching,
		queryFn: () =>
			api.get<SupplyItemSearch>("/api/commerce/admin/supply/items", { q }),
		queryKey: ["commerce", "supply", "admin", "items", q],
		staleTime: 30_000,
	});
	const found = searching ? search.data?.items : NONE;
	const items = useMemo(
		() => (found ? pickerItems(lines, found) : undefined),
		[lines, found]
	);
	const ids = useMemo(() => lines.map((line) => line.id), [lines]);
	const toggle = (item: PickerItem) => {
		setHint("");
		if (ids.includes(item.id)) {
			onChange(lines.filter((line) => line.id !== item.id));
		} else if (lines.length >= maxLines) {
			setHint(`An offer holds at most ${maxLines} different items.`);
		} else {
			const { id, image, name, quality, type } = item;
			onChange([...lines, { id, image, name, quality, quantity: 1, type }]);
		}
	};
	const note = searchNote(q, found);
	// With nothing listed the note says it in the list's place instead.
	const listed = (items?.length ?? 0) > 0;
	return (
		<div className="space-y-2">
			<Label htmlFor={errorId}>Items in one order</Label>
			{lines.length > 0 ? (
				<ul className="space-y-1.5">
					{lines.map((line) => (
						<LineRow
							key={line.id}
							line={line}
							maxQuantity={maxQuantity}
							onQuantity={(quantity) =>
								onChange(
									lines.map((l) => (l.id === line.id ? { ...l, quantity } : l))
								)
							}
							onRemove={() => onChange(lines.filter((l) => l.id !== line.id))}
						/>
					))}
				</ul>
			) : null}
			<Button
				aria-describedby={`${errorId}-hint`}
				id={errorId}
				onClick={() => setOpen(true)}
				type="button"
				variant="secondary"
			>
				<PlusIcon aria-hidden="true" />
				{lines.length > 0 ? "Change items" : "Add items"}
			</Button>
			<p className="text-muted-foreground text-xs" id={`${errorId}-hint`}>
				Up to {maxLines} different items and {maxQuantity} copies of one item.
			</p>
			<ItemPickerDialog
				defaultSort="name"
				description="Search the store by name. Only items you may sell show up."
				empty={
					<p className="text-muted-foreground text-sm">
						{note || "No item you may sell matches."}
					</p>
				}
				error={search.error}
				footer={hint || `${lines.length} of ${maxLines} items`}
				items={items}
				loading={searching && search.isPending}
				onOpenChange={setOpen}
				onRetry={() => search.refetch()}
				onSearch={setQ}
				onToggle={toggle}
				open={open}
				picked={ids}
				title="Items in one order"
				toolbar={
					note && listed ? (
						<p className="text-muted-foreground text-xs" role="status">
							{note}
						</p>
					) : null
				}
			/>
		</div>
	);
}
