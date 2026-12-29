"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
import { Badge } from "@hype/ui/components/badge";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import { XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { FiltersButton } from "@/components/site/filters-button";
import { RememberedReset } from "@/components/site/remembered-list";
import { SearchField, useTypedSearch } from "@/components/site/search-field";
import { SectionCount } from "@/components/site/section-count";
import { useWantedUrl } from "@/components/site/wanted-url";
import { useMe } from "@/hooks/use-me";
import { countLabel } from "@/lib/format";

import {
	LENGTH_OPTIONS,
	missionFilterLabel,
	RAFMOD_OPTIONS,
	showsFiltersOf,
	toggled,
} from "./mission-list-filters";
import {
	SORT_OPTIONS,
	STATUS_OPTIONS,
	WORKSHOP_TYPES,
	type WorkshopFilters,
} from "./types";
import { workshopFiltersOf, workshopHref } from "./workshop-href";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

/** The filters of the address, in the order of their pills. */
const LIST_KEYS = [
	"scope",
	"statuses",
	"types",
	"items",
	"maps",
	"tiers",
	"waves",
	"rafmod",
	"missionMaps",
] as const;
type ListKey = (typeof LIST_KEYS)[number];

const picked = (params: URLSearchParams, key: ListKey) =>
	(params.get(key) ?? "").split(",").filter(Boolean);

/**
 * Filter state lives in the URL ("By Me" in its path). The page passes its parsed query string
 * (`query`) instead of the components reading `useSearchParams()`: that hook
 * needs a Suspense boundary, and React reveals such a boundary late in the
 * stream, which pushed the grid down after first paint (CLS).
 */
function useUrlState(query: string) {
	const { go, pending } = useWantedUrl();
	const params = new URLSearchParams(query);
	const list = (key: ListKey) => picked(params, key);
	const hrefAfter = (mutate: (p: URLSearchParams) => void) => (wanted: URL) => {
		const next = workshopFiltersOf(wanted);
		mutate(next);
		next.delete("page");
		return workshopHref(next);
	};
	const push = (mutate: (p: URLSearchParams) => void) =>
		go(hrefAfter(mutate), { push: true, scroll: true });
	/** The search follows the typing, so it does not fill the history. */
	const find = (text: string) =>
		go(
			hrefAfter((p) => {
				if (text) {
					p.set("search", text);
				} else {
					p.delete("search");
				}
			})
		);
	const toggle = (key: ListKey, value: string) =>
		push((p) => {
			const updated = toggled(picked(p, key), value, key === "rafmod");
			if (updated.length) {
				p.set(key, updated.join(","));
			} else {
				p.delete(key);
			}
		});
	return { find, list, params, pending, push, toggle };
}

/** Leads to your own submissions while one has news (#1869). */
const MINE_MARK = <SectionCount sections={["workshop"]} />;

function CheckGroup({
	title,
	listKey,
	options,
	query,
}: {
	title: string;
	listKey: ListKey;
	options: { label: string; mark?: ReactNode; value: string }[];
	query: string;
}) {
	const { list, toggle } = useUrlState(query);
	if (options.length === 0) {
		return null;
	}
	const active = list(listKey);
	return (
		<fieldset className="space-y-2">
			<legend className="mb-2 font-medium text-muted-foreground text-xs uppercase tracking-wide">
				{title}
			</legend>
			{options.map((o) => (
				<Label
					className="flex items-center gap-2 font-normal text-sm"
					key={o.value}
				>
					<Checkbox
						checked={active.includes(o.value)}
						onCheckedChange={() => toggle(listKey, o.value)}
					/>
					{o.label}
					{o.mark}
				</Label>
			))}
		</fieldset>
	);
}

/** Only missions have these, so picking one leaves only missions. */
function MissionGroups({
	filters,
	query,
}: {
	filters: WorkshopFilters;
	query: string;
}) {
	return (
		<>
			<CheckGroup
				listKey="tiers"
				options={filters.mission.flatMap(({ id, name }) =>
					id ? [{ label: name, value: id }] : []
				)}
				query={query}
				title="Mission Difficulty"
			/>
			<CheckGroup
				listKey="waves"
				options={LENGTH_OPTIONS}
				query={query}
				title="Mission Waves"
			/>
			<CheckGroup
				listKey="rafmod"
				options={RAFMOD_OPTIONS}
				query={query}
				title="Mission Rafmod"
			/>
			<CheckGroup
				listKey="missionMaps"
				options={filters.missionMaps.map((map) => ({
					label: map,
					value: map,
				}))}
				query={query}
				title="Mission Maps"
			/>
		</>
	);
}

/**
 * The checkbox groups of /workshop, each rewriting the query: the right
 * sidebar from a computer up, the filter sheet on a phone or tablet.
 */
export function WorkshopSidebar({
	filters,
	query,
}: {
	filters: WorkshopFilters;
	/** The page's current query string (without `?`). */
	query: string;
}) {
	const { data: me } = useMe();
	const types = useUrlState(query).list("types");
	return (
		<div className="space-y-6">
			{me ? (
				<CheckGroup
					listKey="scope"
					options={[
						{ label: "By Me", mark: MINE_MARK, value: "mine" },
						{ label: "By Others", value: "others" },
						{ label: "My favourites", value: "favourites" },
					]}
					query={query}
					title="Filter"
				/>
			) : null}
			<CheckGroup
				listKey="statuses"
				options={STATUS_OPTIONS}
				query={query}
				title="Status"
			/>
			<CheckGroup
				listKey="types"
				options={WORKSHOP_TYPES.map((t) => ({ label: t, value: t }))}
				query={query}
				title="Type"
			/>
			{showsFiltersOf(types, "Item") ? (
				<CheckGroup
					listKey="items"
					options={filters.item.map((r) => ({
						label: itemTypeName(r.name),
						value: r.name,
					}))}
					query={query}
					title="Item Types"
				/>
			) : null}
			{showsFiltersOf(types, "Map") ? (
				<CheckGroup
					listKey="maps"
					options={filters.map.map((r) => ({ label: r.name, value: r.name }))}
					query={query}
					title="Map Types"
				/>
			) : null}
			{showsFiltersOf(types, "Mission") ? (
				<MissionGroups filters={filters} query={query} />
			) : null}
		</div>
	);
}

const LABELS: Record<string, string> = {
	favourites: "My favourites",
	mine: "By Me",
	others: "By Others",
	...Object.fromEntries(STATUS_OPTIONS.map((s) => [s.value, s.label])),
};

/**
 * Search box, sort select and removable active-filter pills. Below a
 * computer's width the sidebar is hidden and a Filters button opens the
 * same checkbox groups in a sheet from the bottom.
 */
export function WorkshopToolbar({
	filters,
	query,
	total,
}: {
	filters: WorkshopFilters;
	/** The page's current query string (without `?`). */
	query: string;
	/** Submissions that match the current query. */
	total: number;
}) {
	const { find, list, params, pending, push, toggle } = useUrlState(query);
	const typed = useTypedSearch(params.get("search") ?? "", find);
	const [sheetOpen, setSheetOpen] = useState(false);
	const sheetMounted = useOpenedOnce(sheetOpen);
	const active = LIST_KEYS.flatMap((key) =>
		list(key).map((value) => ({ key, value }))
	);
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<SearchField
					{...typed}
					className="min-w-48 flex-1"
					label="Search submissions"
					maxLength={100}
					pending={pending}
					placeholder="Search submissions"
				/>
				<FiltersButton
					active={active.length}
					className="flex-1 sm:flex-none lg:hidden"
					onClick={() => setSheetOpen(true)}
				>
					{MINE_MARK}
				</FiltersButton>
				<OptionSelect
					aria-label="Sort"
					className="w-40"
					onValueChange={(next) =>
						push((p) => {
							p.set("sort", next);
						})
					}
					options={SORT_OPTIONS}
					value={params.get("sort") ?? "new"}
				/>
				<RememberedReset />
			</div>
			{active.length > 0 ? (
				<div className="flex flex-wrap items-center gap-1">
					{active.map(({ key, value }) => (
						<Badge
							className="cursor-pointer"
							key={`${key}:${value}`}
							onClick={() => toggle(key, value)}
							variant="secondary"
						>
							{missionFilterLabel(key, value) ??
								LABELS[value] ??
								itemTypeName(value)}
							<XIcon />
						</Badge>
					))}
				</div>
			) : null}
			{sheetMounted ? (
				<FilterSheet
					canClear={active.length > 0}
					onClear={() =>
						push((p) => {
							for (const key of LIST_KEYS) {
								p.delete(key);
							}
						})
					}
					onOpenChange={setSheetOpen}
					open={sheetOpen}
					showLabel={`Show ${countLabel(total, "submission")}`}
				>
					<div className="pb-2">
						<WorkshopSidebar filters={filters} query={query} />
					</div>
				</FilterSheet>
			) : null}
		</div>
	);
}
