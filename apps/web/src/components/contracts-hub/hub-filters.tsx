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
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import { SearchIcon, SlidersHorizontalIcon, XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { FiltersButton } from "@/components/site/filters-button";
import { RelativeTime } from "@/components/site/relative-time";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { isSubmitEnter } from "@/lib/keys";

import {
	FACET_WORDS,
	facetLabel,
	SORT_WORDS,
	STATUS_WORDS,
} from "./hub-filter-words";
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

function Chip({
	pressed,
	onPress,
	children,
	count,
	label,
}: {
	pressed: boolean;
	onPress: () => void;
	children: ReactNode;
	count?: number;
	/** The name for screen readers when the chip shows more than words. */
	label?: string;
}) {
	return (
		<button
			aria-label={label}
			aria-pressed={pressed}
			className={cn(
				"inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-medium text-sm outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring sm:px-3",
				pressed
					? "bg-primary text-primary-foreground"
					: "bg-tint text-foreground hover:bg-tint-strong",
				!pressed && count === 0 && "text-muted-foreground"
			)}
			onClick={onPress}
			type="button"
		>
			{children}
			{count === undefined ? null : (
				<span
					className={cn(
						"text-xs tabular-nums",
						pressed ? "opacity-80" : "text-muted-foreground"
					)}
				>
					{count}
				</span>
			)}
		</button>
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
					<Chip
						count={f.count}
						key={f.value}
						onPress={() => onChange(toggled(view, facet, f.value))}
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
					</Chip>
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
	const [text, setText] = useState(q);
	const settled = useDebouncedValue(text, 300);
	// The search last sent (or set from outside): only a new settled text
	// searches, so a change made elsewhere just fills the box.
	const sent = useRef(q);
	const search = useRef(onSearch);
	search.current = onSearch;
	useEffect(() => {
		sent.current = q;
		setText(q);
	}, [q]);
	useEffect(() => {
		if (settled.trim() !== sent.current.trim()) {
			sent.current = settled;
			search.current(settled);
		}
	}, [settled]);
	return (
		<div className="relative w-full min-w-0 sm:w-auto sm:max-w-sm sm:flex-1">
			<SearchIcon
				aria-hidden="true"
				className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				aria-label="Search contracts"
				className="h-9 rounded-full pr-8 pl-8"
				maxLength={100}
				onChange={(e) => setText(e.target.value)}
				onKeyDown={(e) => {
					if (isSubmitEnter(e)) {
						sent.current = text;
						onSearch(text);
					}
				}}
				placeholder="Search by name, task, map or mode"
				type="search"
				value={text}
			/>
			{text ? (
				<button
					aria-label="Clear the search"
					className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground outline-none hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
					onClick={() => {
						sent.current = "";
						setText("");
						onSearch("");
					}}
					type="button"
				>
					<XIcon aria-hidden="true" className="size-3.5" />
				</button>
			) : null}
		</div>
	);
}

/** The picked filters outside the page rows, each with a cross to drop it. */
function PickedChips({
	view,
	onChange,
}: {
	view: HubView;
	onChange: (next: HubView) => void;
}) {
	const picked = PANEL.flatMap((facet) =>
		(view[facet] as readonly string[]).map((value) => ({ facet, value }))
	);
	if (picked.length === 0) {
		return null;
	}
	return (
		<ul aria-label="Filters on" className="flex flex-wrap gap-1.5">
			{picked.map(({ facet, value }) => (
				<li key={`${facet}:${value}`}>
					<button
						aria-label={`Remove ${FACET_WORDS[facet]}: ${facetLabel(facet, value)}`}
						className="inline-flex h-7 items-center gap-1 rounded-full border border-border px-2.5 text-xs outline-none hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring"
						onClick={() => onChange(toggled(view, facet, value))}
						type="button"
					>
						<span className="text-muted-foreground">{FACET_WORDS[facet]}:</span>
						<span className="font-medium">{facetLabel(facet, value)}</span>
						<XIcon aria-hidden="true" className="size-3" />
					</button>
				</li>
			))}
		</ul>
	);
}

/**
 * The hub filters: a search, the sort, the type and status chips (each with
 * how many contracts it would show), and a Filters button for the rest
 * (tracking, class, mode, map, reward, difficulty, tier, time limit). The
 * rest opens under the bar on a computer or tablet. On a phone every group,
 * type and status too, opens from the Filters button in the shared sheet
 * from the bottom.
 */
export function HubFilters({
	hub,
	view,
	facets,
	shown,
	onChange,
}: {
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
	const clear = () => onChange({ ...DEFAULT_VIEW, sort: view.sort });
	const kinds = chipValues(facets, "kind", view);
	const statuses = facets.status ?? [];
	const allKinds = kinds.reduce((n, f) => n + f.count, 0);

	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-wrap items-center gap-2">
				<SearchBox
					onSearch={(q) => onChange({ ...view, q: q.trim() })}
					q={view.q}
				/>
				<div className="flex items-center gap-2">
					<OptionSelect<HubSort>
						aria-label="Sort"
						className="h-9 w-44 rounded-full"
						onValueChange={(sort) => onChange({ ...view, sort })}
						options={SORT_OPTIONS}
						value={view.sort}
					/>
					<FiltersButton
						active={sheetOn}
						className="h-9 rounded-full px-3 md:hidden"
						onClick={() => setSheetOpen(true)}
					/>
					<Button
						aria-expanded={open}
						className="h-9 rounded-full px-3 max-md:hidden"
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

			{/* One kind only (Daily): no type row to pick from. */}
			<div
				className={cn(
					"max-md:hidden",
					kinds.length < 2 && view.kind.length === 0 && "hidden"
				)}
			>
				{/* biome-ignore lint/a11y/useSemanticElements: a fieldset will not lay its chips out as a wrapping row */}
				<div aria-label="Type" className="flex flex-wrap gap-1.5" role="group">
					<Chip
						count={allKinds}
						onPress={() => onChange({ ...view, kind: [] })}
						pressed={view.kind.length === 0}
					>
						All
					</Chip>
					{kinds.map((f) => (
						<Chip
							count={f.count}
							key={f.value}
							onPress={() => onChange(toggled(view, "kind", f.value))}
							pressed={(view.kind as readonly string[]).includes(f.value)}
						>
							<span
								aria-hidden="true"
								className="size-2.5 rounded-[3px] bg-(--kind)"
								style={kindVars(f.value as ContractKind)}
							/>
							{facetLabel("kind", f.value)}
						</Chip>
					))}
				</div>
			</div>

			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				{/* biome-ignore lint/a11y/useSemanticElements: same as the type row */}
				<div
					aria-label="Status"
					className="flex flex-wrap gap-1.5 max-md:hidden"
					role="group"
				>
					{statuses.map((f) => (
						<Chip
							count={f.count}
							key={f.value}
							onPress={() => onChange(toggled(view, "status", f.value))}
							pressed={(view.status as readonly string[]).includes(f.value)}
						>
							{STATUS_WORDS[f.value as HubStatus] ?? f.value}
						</Chip>
					))}
				</div>
				{hub.syncedAt ? (
					<p className="text-muted-foreground text-xs">
						Progress from the game:{" "}
						<RelativeTime date={hub.syncedAt} withTitle />
					</p>
				) : null}
			</div>

			{open ? (
				<div className="grid gap-4 rounded-2xl bg-tint/60 p-4 max-md:hidden sm:grid-cols-2 lg:grid-cols-3">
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

			{anyOn ? (
				<div className="flex flex-wrap items-center gap-2">
					<PickedChips onChange={onChange} view={view} />
					<Button onClick={clear} size="sm" variant="ghost">
						Clear filters
					</Button>
				</div>
			) : null}

			{sheetMounted ? (
				<FilterSheet
					canClear={sheetOn > 0}
					onClear={() =>
						onChange({ ...DEFAULT_VIEW, q: view.q, sort: view.sort })
					}
					onOpenChange={setSheetOpen}
					open={sheetOpen}
					showLabel={
						shown === 1 ? "Show 1 contract" : `Show ${shown} contracts`
					}
				>
					<div className="space-y-5 pb-2">
						{SHEET.map((facet) => (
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
	);
}
