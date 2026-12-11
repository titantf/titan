"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { Switch } from "@hype/ui/components/switch";
import { XIcon } from "lucide-react";
import { useId, useState } from "react";

import { QualityDot } from "@/components/items/item-image";
import { ITEM_QUALITIES } from "@/lib/items";

import type { BoardFilters, ItemRef } from "./board-query";
import { ItemSearch } from "./item-search";
import type { TradePostSort } from "./types";

const ANY_QUALITY = "any";
const SORTS: Record<TradePostSort, string> = {
	bumped: "Recently bumped",
	newest: "Newest",
};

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
			<span className="bg-brand/15 inline-flex h-8 max-w-full items-center gap-1 rounded-lg pr-1 pl-2.5 text-sm">
				<span className="text-muted-foreground">{label}:</span>
				<span className="truncate font-medium">{value.label}</span>
				<Button
					aria-label={`Remove the filter ${label}: ${value.label}`}
					onClick={() => onChange(null)}
					size="icon-xs"
					type="button"
					variant="ghost"
				>
					<XIcon />
				</Button>
			</span>
		);
	}
	return (
		<Popover onOpenChange={setOpen} open={open}>
			<PopoverTrigger
				render={<Button size="sm" type="button" variant="secondary" />}
			>
				{label} an item
			</PopoverTrigger>
			<PopoverContent align="start" className="w-72">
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
			</PopoverContent>
		</Popover>
	);
}

/**
 * The board's filters: item name, the item a post has or wants, quality,
 * "posts I can fulfil" (signed in) and the sort order.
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
	const id = useId();
	const set = (patch: Partial<BoardFilters>) =>
		onChange({ ...filters, ...patch });
	return (
		<section
			aria-label="Filters"
			className="bg-card space-y-3 rounded-xl p-3 sm:p-4"
		>
			<div className="flex flex-col gap-3 sm:flex-row sm:items-end">
				<div className="min-w-0 flex-1 space-y-1.5">
					<Label htmlFor={`${id}-q`}>Search by item name</Label>
					<Input
						autoComplete="off"
						id={`${id}-q`}
						onChange={(e) => set({ q: e.target.value })}
						placeholder="An item someone has or wants"
						type="search"
						value={filters.q}
					/>
				</div>
				<div className="space-y-1.5">
					<Label htmlFor={`${id}-quality`}>Quality</Label>
					<Select
						onValueChange={(v) =>
							set({ quality: v === ANY_QUALITY ? "" : String(v) })
						}
						value={filters.quality || ANY_QUALITY}
					>
						<SelectTrigger className="w-full sm:w-40" id={`${id}-quality`}>
							<SelectValue>
								{(v: string) => (v === ANY_QUALITY ? "Any quality" : v)}
							</SelectValue>
						</SelectTrigger>
						<SelectContent>
							<SelectItem value={ANY_QUALITY}>Any quality</SelectItem>
							{ITEM_QUALITIES.map((quality) => (
								<SelectItem key={quality} value={quality}>
									<QualityDot quality={quality} />
									{quality}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
				<div className="space-y-1.5">
					<Label htmlFor={`${id}-sort`}>Sort</Label>
					<Select
						onValueChange={(v) => set({ sort: v as TradePostSort })}
						value={filters.sort}
					>
						<SelectTrigger className="w-full sm:w-44" id={`${id}-sort`}>
							<SelectValue>
								{(v: string) => SORTS[v as TradePostSort] ?? "Sort"}
							</SelectValue>
						</SelectTrigger>
						<SelectContent>
							{Object.entries(SORTS).map(([value, label]) => (
								<SelectItem key={value} value={value}>
									{label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			</div>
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
				{signedIn ? (
					<span className="flex items-center gap-2 sm:ml-auto">
						<Switch
							checked={filters.fulfil}
							id={`${id}-fulfil`}
							onCheckedChange={(fulfil) => set({ fulfil })}
						/>
						<Label htmlFor={`${id}-fulfil`}>Posts I can fulfil</Label>
					</span>
				) : null}
			</div>
		</section>
	);
}
