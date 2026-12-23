"use client";

// The one item picker of the site (#937). A feature hands it every item a
// player could pick, with the reason on any that cannot go (`blocked`), and
// gets search, filters (type, rarity, class), sort and a "Picked" view for
// free. Inline: `ItemPicker`. In a dialog, which is a bottom drawer on a
// phone: `ItemPickerDialog`.

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { QueryState, SkeletonList } from "@/components/site/query-state";
import { formatNumberFull } from "@/lib/format";

import { FilterPill } from "./facet-select";
import type { PickerItem, PickerSort } from "./model";
import { PICKER_GRID, PickerGrid } from "./picker-grid";
import { PickerToolbar } from "./picker-toolbar";
import { type ItemPickerState, useItemPicker } from "./use-item-picker";

export type { PickerItem, PickerSort } from "./model";
export type { ItemPickerOptions } from "./use-item-picker";

export interface ItemPickerProps<T extends PickerItem> {
	/** Under an item that is blocked: the button that frees it. */
	blockedAction?: (item: T) => ReactNode;
	defaultSort?: PickerSort;
	/** Shown instead when there is nothing at all to pick. */
	empty?: ReactNode;
	error?: unknown;
	/** Title of the error box when loading fails. */
	errorTitle?: string;
	/** Every item the player could pick; undefined while loading. */
	items: readonly T[] | undefined;
	loading?: boolean;
	/** A line under each name (the value, a price). */
	meta?: (item: T) => ReactNode;
	onRetry?: () => void;
	/** Server search for a whole catalogue (see `ItemPickerOptions`). */
	onSearch?: (search: string) => void;
	/** Tap on an item that can be picked (blocked items do nothing). */
	onToggle: (item: T) => void;
	/** Ids picked so far. */
	picked: readonly string[];
	/** The feature's own controls under the search (tabs, "Add all"). */
	toolbar?: ReactNode;
}

function Skeleton() {
	return (
		<div className={PICKER_GRID}>
			<SkeletonList className="aspect-square rounded-xl" count={12} />
		</div>
	);
}

/** "142 of 300 items", "Picked only" and "Clear filters". */
function ResultLine<T extends PickerItem>({
	loading,
	picker,
}: {
	/** The items are on their way: "0 items" would read as "none found". */
	loading: boolean;
	picker: ItemPickerState<T>;
}) {
	const shown = picker.results.length;
	let status = `${formatNumberFull(picker.total)} items`;
	if (loading) {
		status = "Loading items";
	} else if (picker.filtered) {
		status = `${formatNumberFull(shown)} of ${status}`;
	}
	const picked = picker.pickedSet.size;
	return (
		<div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
			<span className="tabular-nums" role="status">
				{status}
			</span>
			{picker.tradableChoice ? (
				<FilterPill
					on={picker.tradableOnly}
					onChange={(tradableOnly) => picker.set({ tradableOnly })}
				>
					Tradable only
				</FilterPill>
			) : null}
			{picked > 0 ? (
				<FilterPill
					on={picker.pickedOnly}
					onChange={(pickedOnly) => picker.set({ pickedOnly })}
				>
					Picked ({picked})
				</FilterPill>
			) : null}
			{picker.filtered ? (
				<button
					className="rounded-full px-2.5 py-1 font-medium text-foreground hover:bg-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					onClick={picker.reset}
					type="button"
				>
					Clear filters
				</button>
			) : null}
		</div>
	);
}

function NoMatch({ onReset }: { onReset: () => void }) {
	return (
		<div className="rounded-2xl bg-tint p-5 text-sm">
			<p className="font-semibold">No item matches</p>
			<p className="mt-1 text-muted-foreground">
				Try another word, or clear the filters to see everything again.
			</p>
			<Button className="mt-3" onClick={onReset} size="sm" variant="secondary">
				Clear filters
			</Button>
		</div>
	);
}

function Results<T extends PickerItem>({
	props,
	picker,
}: {
	props: ItemPickerProps<T>;
	picker: ItemPickerState<T>;
}) {
	const { items, loading, error, onRetry, empty } = props;
	// A server search that finds nothing is "no match", not "nothing to pick".
	const searching = Boolean(props.onSearch && picker.query.search.trim());
	return (
		<QueryState
			empty={empty ?? <p className="text-muted-foreground">Nothing to pick.</p>}
			error={items ? null : error}
			errorTitle={props.errorTitle ?? "Couldn't load your items"}
			isEmpty={(items?.length ?? 0) === 0 && !searching}
			loading={Boolean(loading) && !items}
			onRetry={() => onRetry?.()}
			skeleton={<Skeleton />}
		>
			{picker.results.length === 0 ? (
				<NoMatch onReset={picker.reset} />
			) : (
				<PickerGrid
					blockedAction={props.blockedAction}
					items={picker.results}
					meta={props.meta}
					onToggle={props.onToggle}
					picked={picker.pickedSet}
				/>
			)}
		</QueryState>
	);
}

const NONE: readonly never[] = [];

/**
 * The picker in the page: toolbar on top, the grid scrolls in `className`'s
 * height, which a phone's bottom drawer around it must not squeeze.
 */
export function ItemPicker<T extends PickerItem>({
	className,
	...props
}: ItemPickerProps<T> & { className?: string }) {
	const picker = useItemPicker(props.items ?? NONE, props.picked, {
		defaultSort: props.defaultSort,
		onSearch: props.onSearch,
	});
	return (
		<div className={cn("flex shrink-0 flex-col gap-2", className)}>
			<PickerToolbar picker={picker} />
			{props.toolbar}
			<ResultLine
				loading={Boolean(props.loading) && !props.items}
				picker={picker}
			/>
			<div className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1">
				<Results picker={picker} props={props} />
			</div>
		</div>
	);
}

/**
 * The picker in a dialog: large on a computer, a bottom drawer of half the
 * screen on a phone, with the search and filters pinned on top and Done
 * pinned at the bottom while the items scroll.
 */
export function ItemPickerDialog<T extends PickerItem>({
	open,
	onOpenChange,
	title,
	description,
	footer,
	doneLabel = "Done",
	...props
}: ItemPickerProps<T> & {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: ReactNode;
	description?: ReactNode;
	/** Left of Done: "3 of 5 picked", a total. */
	footer?: ReactNode;
	doneLabel?: string;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="gap-3 sm:flex sm:h-[min(85dvh,48rem)] sm:max-w-4xl sm:flex-col">
				{open ? (
					<DialogBody
						description={description}
						doneLabel={doneLabel}
						footer={footer}
						onDone={() => onOpenChange(false)}
						props={props}
						title={title}
					/>
				) : null}
			</DialogContent>
		</Dialog>
	);
}

function DialogBody<T extends PickerItem>({
	props,
	title,
	description,
	footer,
	doneLabel,
	onDone,
}: {
	props: ItemPickerProps<T>;
	title: ReactNode;
	description?: ReactNode;
	footer?: ReactNode;
	doneLabel: string;
	onDone: () => void;
}) {
	const picker = useItemPicker(props.items ?? NONE, props.picked, {
		defaultSort: props.defaultSort,
		onSearch: props.onSearch,
	});
	return (
		<>
			<DialogHeader className="gap-2 bg-popover pb-1">
				<DialogTitle>{title}</DialogTitle>
				{description ? (
					<DialogDescription className="max-sm:sr-only">
						{description}
					</DialogDescription>
				) : null}
				<PickerToolbar picker={picker} />
				{props.toolbar}
				<ResultLine
					loading={Boolean(props.loading) && !props.items}
					picker={picker}
				/>
			</DialogHeader>
			<div className="-mx-1 px-1 sm:min-h-0 sm:flex-1 sm:overflow-y-auto sm:overscroll-contain">
				<Results picker={picker} props={props} />
			</div>
			<DialogFooter className="flex-row items-center justify-between gap-3 sm:justify-between">
				<div className="min-w-0 text-muted-foreground text-sm tabular-nums">
					{footer}
				</div>
				<Button onClick={onDone}>{doneLabel}</Button>
			</DialogFooter>
		</>
	);
}
