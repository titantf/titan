"use client";

// The one search, filter and sort bar of every list of items (#1771): the
// item picker (`PickerToolbar`) and the pages use this same one. It only
// draws: the list hands it what can be chosen and gets each choice back.

import { Button } from "@hype/ui/components/button";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { cn } from "@hype/ui/lib/utils";
import { SlidersHorizontalIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";

import { type ListChoices, ListControls } from "./list-controls";
import { PickerSearch } from "./picker-search";

export type { ListFilter, ListPill, ListSort } from "./list-controls";

/* The phone's drawer is a chunk of its own, loaded on first open. */
const ListDrawer = dynamic(
	() => import("./list-drawer").then((m) => m.ListDrawer),
	{ ssr: false }
);

/** How long a list from the server waits after the last key. */
const SEARCH_DELAY_MS = 300;

export interface ListSearch {
	label?: string;
	/** The longest search the server takes. */
	max?: number;
	/** The shortest search the server takes; a shorter one asks for all. */
	min?: number;
	onChange: (search: string) => void;
	placeholder: string;
	/** The server searches: ask it after a short pause, not on every key. */
	remote?: boolean;
	value: string;
}

/**
 * A search the server answers. When it changes from outside (Back, a cleared
 * filter) the field follows, unless it already says the same.
 */
function RemoteSearch({
	label,
	max,
	min = 1,
	onChange,
	placeholder,
	value,
}: Omit<ListSearch, "remote">) {
	const [text, setText] = useState(value);
	const [seen, setSeen] = useState(value);
	// The last search asked for: its late answer must not undo newer typing.
	const [asked, setAsked] = useState(value);
	if (seen !== value) {
		setSeen(value);
		if (value !== asked) {
			setAsked(value);
			setText(value);
		}
	}
	useEffect(() => {
		const typed = text.trim();
		const next = typed.length < min ? "" : typed;
		if (next === asked) {
			return;
		}
		// Emptied: every item again, at once.
		const timer = setTimeout(
			() => {
				setAsked(next);
				onChange(next);
			},
			next ? SEARCH_DELAY_MS : 0
		);
		return () => clearTimeout(timer);
	}, [text, asked, min, onChange]);
	return (
		<PickerSearch
			label={label}
			onChange={(next) => setText(next.slice(0, max))}
			placeholder={placeholder}
			value={text}
		/>
	);
}

/**
 * The bar's search by itself, for a page that has it at the top and its list
 * further down, under a `ListBar` without a search.
 */
export function ListSearchBox({ max, min, remote, ...search }: ListSearch) {
	return remote ? (
		<RemoteSearch max={max} min={min} {...search} />
	) : (
		<PickerSearch {...search} />
	);
}

/**
 * A search with buttons beside it. The search keeps the room its hint needs:
 * where they do not all fit (a phone), the last buttons go to the next line.
 */
export function SearchRow({
	children,
	className,
	search,
}: {
	children?: ReactNode;
	className?: string;
	search?: ListSearch;
}) {
	return (
		<div className={cn("flex flex-wrap items-center gap-2", className)}>
			{search ? (
				<div className="flex min-w-52 flex-1">
					<ListSearchBox {...search} />
				</div>
			) : null}
			{children}
		</div>
	);
}

/**
 * Search, then sort and filters. On a phone the sort and filters open in a
 * bottom drawer from the Filters button by the search.
 */
export function ListBar({
	action,
	className,
	noun = "items",
	onClear,
	search,
	shown,
	...choices
}: ListChoices & {
	/**
	 * Beside the search: `ListReset` on a page that keeps its choices. Without
	 * a search in the bar it shows on a phone only, beside the Filters button.
	 */
	action?: ReactNode;
	className?: string;
	/** What the list holds, on the drawer's button until `shown` is known. */
	noun?: string;
	/** Every filter and switch off again. */
	onClear: () => void;
	search?: ListSearch;
	/** How many the list shows now, on the drawer's button, once known. */
	shown?: number;
}) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	const { extra, extraOn = 0, filters, pills = [], sort } = choices;
	const active =
		filters.filter((filter) => filter.value).length +
		pills.filter((pill) => pill.on).length +
		extraOn;
	const title = sort ? "Sort and filters" : "Filters";
	const any = Boolean(extra || filters.length || pills.length || sort);
	return (
		<div className={cn("flex flex-col gap-2", className)}>
			<SearchRow className={search ? undefined : "md:hidden"} search={search}>
				{any ? (
					<Button
						aria-haspopup="dialog"
						aria-label={active ? `${title}, ${active} on` : title}
						className={cn("shrink-0 md:hidden", !search && "flex-1")}
						onClick={() => setOpen(true)}
						type="button"
						variant="secondary"
					>
						<SlidersHorizontalIcon aria-hidden="true" />
						Filters
						{active ? (
							<span className="rounded-full bg-primary px-1.5 text-primary-foreground text-xs tabular-nums">
								{active}
							</span>
						) : null}
					</Button>
				) : null}
				{action}
			</SearchRow>
			{any ? (
				<div className="hidden flex-wrap items-center gap-2 md:flex">
					<ListControls {...choices} />
				</div>
			) : null}
			{mounted ? (
				<ListDrawer
					{...choices}
					canClear={active > 0}
					noun={noun}
					onClear={onClear}
					onOpenChange={setOpen}
					open={open}
					shown={shown}
					title={title}
				/>
			) : null}
		</div>
	);
}

/** Under the bar: how many of how many, the switches, and the way back. */
export function ListLine({
	action,
	children,
	status,
}: {
	/** `ClearFilters`, or `ListReset` on a list that keeps its choices. */
	action?: ReactNode;
	/** `FilterPill`s. */
	children?: ReactNode;
	status: string;
}) {
	return (
		<div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
			<span className="tabular-nums" role="status">
				{status}
			</span>
			{children}
			{action}
		</div>
	);
}

export function ClearFilters({ onClear }: { onClear: () => void }) {
	return (
		<button
			className="rounded-full px-2.5 py-1 font-medium text-foreground hover:bg-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			onClick={(event) => {
				keepFocusNear(event);
				onClear();
			}}
			type="button"
		>
			Clear filters
		</button>
	);
}

/** Shown in place of the list when nothing passes the search and filters. */
export function NoMatch({
	onClear,
	title = "No item matches",
}: {
	onClear: () => void;
	title?: string;
}) {
	return (
		<div className="rounded-2xl bg-tint p-5 text-sm">
			<p className="font-semibold">{title}</p>
			<p className="mt-1 text-muted-foreground">
				Try another word, or clear the filters to see everything again.
			</p>
			<Button
				className="mt-3"
				onClick={(event) => {
					keepFocusNear(event);
					onClear();
				}}
				size="sm"
				variant="secondary"
			>
				Clear filters
			</Button>
		</div>
	);
}
