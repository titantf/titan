"use client";

import {
	activeFilterCount,
	DEFAULT_VIEW,
	HUB_SORTS,
	type HubFacet,
	type HubFacets,
	type HubFacetValue,
	type HubSort,
	type HubView,
} from "@hype/contracts/contracts-hub-view";
import { Button } from "@hype/ui/components/button";
import { OptionSelect } from "@hype/ui/components/option-select";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { cn } from "@hype/ui/lib/utils";
import { SlidersHorizontalIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { FilterChip } from "@/components/site/filter-chip";
import { FiltersButton } from "@/components/site/filters-button";
import { PickedChips, type PickedFilter } from "@/components/site/picked-chips";
import { PinnedBar } from "@/components/site/pinned-bar";
import { RelativeTime } from "@/components/site/relative-time";
import { SearchField, useTypedSearch } from "@/components/site/search-field";

import {
	FACET_WORDS,
	facetLabel,
	SORT_WORDS,
	STATUS_WORDS,
} from "./hub-filter-words";
import { HubLayoutSwitch } from "./hub-layout-switch";
import { kindVars } from "./kind-meta";
import type { ContractKind, ContractsHub, HubStatus } from "./types";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

/** The groups of the filter panel, in order. Type and status sit on the page. */
const PANEL: readonly HubFacet[] = [
	"track",
	"cls",
	"mode",
	"map",
	"reward",
	"level",
	"tier",
	"time",
];
/** On a phone the sheet holds every group. */
const SHEET: readonly HubFacet[] = ["status", "kind", ...PANEL];

const SORT_OPTIONS = HUB_SORTS.map((value) => ({
	label: SORT_WORDS[value],
	value,
}));

/** A chip with how many contracts it would show; an empty one is dimmed. */
function CountChip({
	children,
	count,
	onClick,
	pressed,
}: {
	children: ReactNode;
	count: number;
	onClick: () => void;
	pressed: boolean;
}) {
	return (
		<FilterChip
			className={cn(!pressed && count === 0 && "text-muted-foreground")}
			count={count}
			onClick={onClick}
			pressed={pressed}
		>
			{children}
		</FilterChip>
	);
}

/** Values worth a chip: the ones that would show something, and the picked ones. */
function chipValues(
	facets: HubFacets,
	facet: HubFacet,
	view: HubView
): HubFacetValue[] {
	const picked: readonly string[] = view[facet];
	return (facets[facet] ?? []).filter(
		(f) => f.count > 0 || picked.includes(f.value)
	);
}

function toggled(view: HubView, facet: HubFacet, value: string): HubView {
	const list: readonly string[] = view[facet];
	const next = list.includes(value)
		? list.filter((v) => v !== value)
		: [...list, value];
	return { ...view, [facet]: next };
}

/** One group of chips: a facet with every value and its count. */
function FacetGroup({
	facet,
	facets,
	view,
	onChange,
}: {
	facet: HubFacet;
	facets: HubFacets;
	view: HubView;
	onChange: (next: HubView) => void;
}) {
	const values = chipValues(facets, facet, view);
	// A group with one value and nothing picked filters nothing.
	if (values.length < 2 && view[facet].length === 0) {
		return null;
	}
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset will not lay its chips out as a wrapping row
		<div aria-label={FACET_WORDS[facet]} className="space-y-2" role="group">
			<p className="font-medium text-muted-foreground text-xs">
				{FACET_WORDS[facet]}
			</p>
			<div className="flex flex-wrap gap-1.5">
				{values.map((f) => (
					<CountChip
						count={f.count}
						key={f.value}
						onClick={() => onChange(toggled(view, facet, f.value))}
						pressed={(view[facet] as readonly string[]).includes(f.value)}
					>
						{facet === "kind" ? (
							<span
								aria-hidden="true"
								className="size-2.5 rounded-[3px] bg-(--kind)"
								style={kindVars(f.value as ContractKind)}
							/>
						) : null}
						{facetLabel(facet, f.value)}
					</CountChip>
				))}
			</div>
		</div>
	);
}

/** The text search: the page asks the API once typing stops. */
function SearchBox({
	q,
	onSearch,
}: {
	q: string;
	onSearch: (q: string) => void;
}) {
	const typed = useTypedSearch(q, onSearch);
	return (
		<SearchField
			{...typed}
			className="w-full min-w-0 sm:w-auto sm:grow sm:basis-64 xl:max-w-sm"
			label="Search contracts"
			maxLength={100}
			placeholder="Search by name, task or map"
		/>
	);
}

/** The picked filters outside the page rows. */
const pickedOf = (
	view: HubView,
	onChange: (next: HubView) => void
): PickedFilter[] =>
	PANEL.flatMap((facet) =>
		(view[facet] as readonly string[]).map((value) => ({
			key: `${facet}:${value}`,
			label: FACET_WORDS[facet],
			onRemove: () => onChange(toggled(view, facet, value)),
			value: facetLabel(facet, value),
		}))
	);

/**
 * The hub filters: a search, the sort, the type and status chips (each
 * with how many contracts it would show), and a Filters button for the rest
 * (tracking, class, mode, map, reward, difficulty, tier, time limit). The
 * rest opens under the bar on a computer or tablet. On a phone every group,
 * type and status too, opens from the Filters button in the shared sheet
 * from the bottom. `board` leaves the status out: the board's tabs show each
 * state in a place of its own (#1667). The view switch (#990) is at the end.
 * The search, the sort and the button stay on screen (#4589), on a phone
 * without the search unless it has the focus: put this straight into the box
 * that holds the list.
 */
export function HubFilters({
	board = false,
	hub,
	view,
	facets,
	shown,
	onChange,
}: {
	board?: boolean;
	hub: ContractsHub;
	view: HubView;
	facets: HubFacets;
	/** How many contracts the view shows now. */
	shown: number;
	onChange: (next: HubView) => void;
}) {
	const [open, setOpen] = useState(false);
	const [sheetOpen, setSheetOpen] = useState(false);
	const sheetMounted = useOpenedOnce(sheetOpen);
	const sheetOn = activeFilterCount(view) - (view.q.trim() === "" ? 0 : 1);
	const panelOn = PANEL.reduce((n, facet) => n + view[facet].length, 0);
	const anyOn = activeFilterCount(view) > 0;
	const clear = () =>
		onChange({ ...DEFAULT_VIEW, layout: view.layout, sort: view.sort });
	const kinds = chipValues(facets, "kind", view);
	const statuses = board ? [] : (facets.status ?? []);
	const sheet = SHEET.filter((facet) => !(board && facet === "status"));
	const shownLabel = shown === 1 ? "1 contract" : `${shown} contracts`;
	const allKinds = kinds.reduce((n, f) => n + f.count, 0);

	return (
		<>
			<PinnedBar className="max-md:top-[calc(env(safe-area-inset-top)-2.5rem)] max-md:has-[input:focus]:top-[env(safe-area-inset-top)]">
				<div className="flex flex-wrap items-center gap-2">
					<SearchBox onSearch={(q) => onChange({ ...view, q })} q={view.q} />
					<div className="flex min-w-0 items-center gap-2 max-md:w-full">
						<div className="min-w-0 max-md:flex-[3]">
							<OptionSelect<HubSort>
								aria-label="Sort"
								className="md:w-44"
								onValueChange={(sort) => onChange({ ...view, sort })}
								options={SORT_OPTIONS}
								value={view.sort}
							/>
						</div>
						<HubLayoutSwitch
							className="max-md:flex-[2]"
							layout={view.layout}
							onLayout={(layout) => onChange({ ...view, layout })}
						/>
						<FiltersButton
							active={sheetOn}
							className="shrink-0 md:hidden"
							onClick={() => setSheetOpen(true)}
						/>
						<Button
							aria-expanded={open}
							className="max-md:hidden"
							onClick={() => setOpen((on) => !on)}
							variant="outline"
						>
							<SlidersHorizontalIcon aria-hidden="true" />
							Filters
							{panelOn > 0 ? (
								<span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-primary-foreground text-xs tabular-nums">
									{panelOn}
								</span>
							) : null}
						</Button>
					</div>
				</div>
				{open ? (
					<div className="mt-3 grid max-h-[50dvh] gap-4 overflow-y-auto overscroll-contain rounded-2xl bg-tint/60 p-4 max-md:hidden sm:grid-cols-2 lg:grid-cols-3">
						{PANEL.map((facet) => (
							<FacetGroup
								facet={facet}
								facets={facets}
								key={facet}
								onChange={onChange}
								view={view}
							/>
						))}
					</div>
				) : null}
			</PinnedBar>
			<div className="flex flex-col gap-3">
				{/* The cards change without a word: say how many are left. */}
				<p className="sr-only" role="status">
					{shownLabel}
				</p>
				{/* One kind only (Daily): no type row to pick from. */}
				<div
					className={cn(
						"max-md:hidden",
						kinds.length < 2 && view.kind.length === 0 && "hidden"
					)}
				>
					{/* biome-ignore lint/a11y/useSemanticElements: a fieldset will not lay its chips out as a wrapping row */}
					<div
						aria-label="Type"
						className="flex flex-wrap gap-1.5"
						role="group"
					>
						<CountChip
							count={allKinds}
							onClick={() => onChange({ ...view, kind: [] })}
							pressed={view.kind.length === 0}
						>
							All
						</CountChip>
						{kinds.map((f) => (
							<CountChip
								count={f.count}
								key={f.value}
								onClick={() => onChange(toggled(view, "kind", f.value))}
								pressed={(view.kind as readonly string[]).includes(f.value)}
							>
								<span
									aria-hidden="true"
									className="size-2.5 rounded-[3px] bg-(--kind)"
									style={kindVars(f.value as ContractKind)}
								/>
								{facetLabel("kind", f.value)}
							</CountChip>
						))}
					</div>
				</div>

				<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
					{statuses.length > 0 ? (
						// biome-ignore lint/a11y/useSemanticElements: same as the type row
						<div
							aria-label="Status"
							className="flex flex-wrap gap-1.5 max-md:hidden"
							role="group"
						>
							{statuses.map((f) => (
								<CountChip
									count={f.count}
									key={f.value}
									onClick={() => onChange(toggled(view, "status", f.value))}
									pressed={(view.status as readonly string[]).includes(f.value)}
								>
									{STATUS_WORDS[f.value as HubStatus] ?? f.value}
								</CountChip>
							))}
						</div>
					) : null}
					{hub.syncedAt ? (
						<p className="text-muted-foreground text-xs">
							Progress from the game:{" "}
							<RelativeTime date={hub.syncedAt} withTitle />
						</p>
					) : null}
				</div>

				{anyOn ? (
					<div className="flex flex-wrap items-center gap-2">
						<PickedChips picked={pickedOf(view, onChange)} />
						<Button
							onClick={(event) => {
								keepFocusNear(event);
								clear();
							}}
							size="sm"
							variant="ghost"
						>
							Clear filters
						</Button>
					</div>
				) : null}

				{sheetMounted ? (
					<FilterSheet
						canClear={sheetOn > 0}
						onClear={() =>
							onChange({
								...DEFAULT_VIEW,
								layout: view.layout,
								q: view.q,
								sort: view.sort,
							})
						}
						onOpenChange={setSheetOpen}
						open={sheetOpen}
						showLabel={`Show ${shownLabel}`}
					>
						<div className="space-y-5 pb-2">
							{sheet.map((facet) => (
								<FacetGroup
									facet={facet}
									facets={facets}
									key={facet}
									onChange={onChange}
									view={view}
								/>
							))}
						</div>
					</FilterSheet>
				) : null}
			</div>
		</>
	);
}
