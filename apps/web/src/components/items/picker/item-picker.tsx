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
import { ListReset } from "@hype/ui/components/list-reset";
import { usePhone } from "@hype/ui/hooks/use-media-query";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { QueryState, SkeletonList } from "@/components/site/query-state";
import { useT } from "@/i18n/provider";
import { formatNumberFull } from "@/lib/format";

import { FilterPill } from "./facet-select";
import { ClearFilters, ListLine, NoMatch } from "./list-bar";
import type { PickerItem, PickerSort } from "./model";
import { PICKER_GRID, PickerGrid, type PickerSteps } from "./picker-grid";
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
	/** The mouse or the keyboard is on an item, or left it (null). */
	onLook?: (item: T | null) => void;
	onRetry?: () => void;
	/** Server search for a whole catalogue (see `ItemPickerOptions`). */
	onSearch?: (search: string) => void;
	/** Tap on an item that can be picked (blocked items do nothing). */
	onToggle: (item: T) => void;
	/** Ids picked so far. */
	picked: readonly string[];
	/** Keep the sort and filters under this name (see `ItemPickerOptions`). */
	remember?: string;
	/** Several copies of one item: `onToggle` adds one, the tile's chip takes one. */
	steps?: PickerSteps<T>;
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

/** Back to the default list; a picker that keeps its choices forgets them. */
function PickerReset<T extends PickerItem>({
	picker,
}: {
	picker: ItemPickerState<T>;
}) {
	if (picker.pending) {
		return (
			<ListReset
				changed={picker.changed || picker.filtered}
				onReset={picker.restart}
			/>
		);
	}
	return picker.filtered ? <ClearFilters onClear={picker.reset} /> : null;
}

/** "142 of 300 items", the switches and the way back to the whole list. */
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
	const { offer, query, set } = picker;
	return (
		<ListLine action={<PickerReset picker={picker} />} status={status}>
			{offer.tradable ? (
				<FilterPill
					on={query.tradableOnly}
					onChange={(tradableOnly) => set({ tradableOnly })}
				>
					Tradable only
				</FilterPill>
			) : null}
			{offer.unusual ? (
				<FilterPill
					on={query.unusualOnly}
					onChange={(unusualOnly) => set({ unusualOnly })}
				>
					Unusual only
				</FilterPill>
			) : null}
			{offer.shiny ? (
				<FilterPill
					on={query.shinyOnly}
					onChange={(shinyOnly) => set({ shinyOnly })}
				>
					Shiny only
				</FilterPill>
			) : null}
			{offer.painted ? (
				<FilterPill
					on={query.paintedOnly}
					onChange={(paintedOnly) => set({ paintedOnly })}
				>
					Painted only
				</FilterPill>
			) : null}
			{picked > 0 ? (
				<FilterPill
					on={query.pickedOnly}
					onChange={(pickedOnly) => set({ pickedOnly })}
				>
					Picked ({picked})
				</FilterPill>
			) : null}
		</ListLine>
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
				<NoMatch onClear={picker.reset} />
			) : (
				<PickerGrid
					all={items}
					blockedAction={props.blockedAction}
					items={picker.results}
					meta={props.meta}
					onLook={props.onLook}
					onToggle={props.onToggle}
					picked={picker.pickedSet}
					steps={props.steps}
				/>
			)}
		</QueryState>
	);
}

/** The feature's own controls and the result line, under the search. */
function PickerTools<T extends PickerItem>({
	picker,
	props,
}: {
	picker: ItemPickerState<T>;
	props: ItemPickerProps<T>;
}) {
	return (
		<>
			{props.toolbar}
			<ResultLine
				loading={Boolean(props.loading) && !props.items}
				picker={picker}
			/>
		</>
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
		remember: props.remember,
	});
	return (
		<div
			className={cn("flex shrink-0 flex-col gap-2", className)}
			{...picker.pending}
		>
			<PickerToolbar picker={picker} />
			<PickerTools picker={picker} props={props} />
			<div className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1">
				<Results picker={picker} props={props} />
			</div>
		</div>
	);
}

/**
 * The picker in a dialog: large on a computer, a bottom drawer of half the
 * screen on a phone, with the search pinned on top and Done pinned at the
 * bottom while the items scroll.
 */
export function ItemPickerDialog<T extends PickerItem>({
	actions,
	open,
	onOpenChange,
	title,
	description,
	footer,
	instead,
	lead,
	single = false,
	...props
}: ItemPickerProps<T> & {
	/** Buttons left of Done, in place of `footer`; on a phone too. */
	actions?: ReactNode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: ReactNode;
	description?: ReactNode;
	/** Left of Done: "3 of 5 picked", a total, or a note. */
	footer?: ReactNode;
	/** Shown in the window in place of all of it: a step of its own. */
	instead?: ReactNode;
	/** Controls above the items that scroll away with them. */
	lead?: ReactNode;
	/** A tap picks the item and closes the window: there is nothing to finish. */
	single?: boolean;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="gap-3 sm:max-w-4xl md:flex md:h-[min(85dvh,48rem)] md:flex-col">
				{open
					? (instead ?? (
							<DialogBody
								actions={actions}
								description={description}
								footer={footer}
								lead={lead}
								onDone={() => onOpenChange(false)}
								props={props}
								single={single}
								title={title}
							/>
						))
					: null}
			</DialogContent>
		</Dialog>
	);
}

function DialogBody<T extends PickerItem>({
	actions,
	props,
	title,
	description,
	footer,
	lead,
	onDone,
	single,
}: {
	actions?: ReactNode;
	props: ItemPickerProps<T>;
	title: ReactNode;
	description?: ReactNode;
	footer?: ReactNode;
	lead?: ReactNode;
	onDone: () => void;
	single: boolean;
}) {
	const t = useT();
	const phone = usePhone();
	const picker = useItemPicker(props.items ?? NONE, props.picked, {
		defaultSort: props.defaultSort,
		onSearch: props.onSearch,
		remember: props.remember,
	});
	return (
		<>
			<DialogHeader className="gap-2 bg-popover pb-1">
				<DialogTitle>{title}</DialogTitle>
				{description ? (
					<DialogDescription className="max-md:sr-only">
						{description}
					</DialogDescription>
				) : null}
				<PickerToolbar picker={picker} />
				{phone ? null : <PickerTools picker={picker} props={props} />}
			</DialogHeader>
			<div className="-mx-1 px-1 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain">
				{/* Half a phone's screen is little: pinned, these left room for one
				    row of items (#2887). */}
				{phone ? (
					<div className="flex flex-col gap-2 pb-3">
						<PickerTools picker={picker} props={props} />
					</div>
				) : null}
				{lead ? <div className="pb-3">{lead}</div> : null}
				<Results picker={picker} props={props} />
				{phone && single && footer ? (
					<p className="pt-3 text-muted-foreground text-sm">{footer}</p>
				) : null}
			</div>
			{phone && single && !actions ? null : (
				<DialogFooter className="flex-row items-center justify-between gap-3 sm:justify-between">
					<div className="min-w-0 flex-1 text-muted-foreground text-sm tabular-nums">
						{actions ?? footer}
					</div>
					{/* The handle and the X close a phone's drawer. */}
					{phone && single ? null : (
						<Button className="shrink-0" onClick={onDone}>
							{single ? t("Close") : "Done"}
						</Button>
					)}
				</DialogFooter>
			)}
		</>
	);
}
