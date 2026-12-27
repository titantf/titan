"use client";

import {
	STAFF_CONTENT_KINDS,
	STAFF_CONTENT_STATES,
	type StaffContentKind,
	type StaffContentPage,
	type StaffContentSort,
	type StaffContentStateFilter,
	staffContentSorts,
} from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useId } from "react";

import { useZonePlace } from "@/hooks/use-viewer-zone";

import { AuthorFilterChip } from "../content/parts";
import {
	FilterBar,
	FilterChips,
	type FilterOption,
	SearchField,
	SortSelect,
} from "../kit/controls";
import { KIND_PLURAL } from "./words";

/**
 * Filters of the posts manager, kept in the address bar. Defaults are left
 * out of the address; the player page links here with `author`.
 */
export const POSTS_FILTERS = {
	author: "",
	from: "",
	kind: "post",
	q: "",
	sort: "newest",
	state: "visible",
	to: "",
};

export type PostsFilters = typeof POSTS_FILTERS;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const dateOf = (value: string): string => (DATE_RE.test(value) ? value : "");

/** The filters as the API takes them; anything unknown falls back to its default. */
export function readPostsFilters(filters: PostsFilters) {
	const kind: StaffContentKind =
		STAFF_CONTENT_KINDS.find((k) => k === filters.kind) ?? "post";
	const state: StaffContentStateFilter =
		STAFF_CONTENT_STATES.find((s) => s === filters.state) ?? "visible";
	const sorts = staffContentSorts(kind, state);
	return {
		from: dateOf(filters.from),
		kind,
		sort: sorts.find((s) => s === filters.sort) ?? "newest",
		sorts,
		state,
		to: dateOf(filters.to),
	};
}

const KIND_OPTIONS: FilterOption<StaffContentKind>[] = [
	{ label: "Posts", value: "post" },
	{ label: "Comments", value: "comment" },
	{ label: "Profile comments", value: "wall" },
];

const SORT_LABEL: Record<StaffContentSort, string> = {
	comments: "Most comments",
	liked: "Most liked",
	newest: "Newest first",
	oldest: "Oldest first",
	removed: "Recently removed",
};

const SEARCH_PLACEHOLDER: Record<StaffContentKind, string> = {
	comment: "Words in a comment",
	post: "Words in a post",
	wall: "Words in a profile comment",
};

/**
 * Kind, search, state, author, order and the date range. An order that does
 * not exist for the new kind or state goes back to "Newest first".
 */
export function PostsFilterBar({
	filters,
	setFilters,
	text,
	setText,
	data,
	loading,
}: {
	filters: PostsFilters;
	setFilters: (patch: Partial<PostsFilters>) => void;
	/** The search box (the address follows 300 ms later). */
	text: string;
	setText: (value: string) => void;
	data: StaffContentPage | undefined;
	loading: boolean;
}) {
	const id = useId();
	const place = useZonePlace();
	const { from, kind, sort, sorts, state, to } = readPostsFilters(filters);
	const sortFor = (nextKind: StaffContentKind, nextState: typeof state) =>
		staffContentSorts(nextKind, nextState).includes(sort) ? sort : "newest";
	const counts = data?.counts;
	const stateOptions: FilterOption<StaffContentStateFilter>[] = [
		{ count: counts?.visible, label: "Visible", value: "visible" },
		{ count: counts?.removed, label: "Removed", value: "removed" },
		{
			count: counts ? counts.visible + counts.removed : undefined,
			label: "All",
			value: "all",
		},
	];
	return (
		<>
			<FilterChips
				label="Kind"
				onChange={(next) =>
					setFilters({ kind: next, sort: sortFor(next, state) })
				}
				options={KIND_OPTIONS}
				value={kind}
			/>
			<FilterBar>
				<SearchField
					label={`Search ${KIND_PLURAL[kind]}`}
					onChange={setText}
					placeholder={SEARCH_PLACEHOLDER[kind]}
					value={text}
				/>
				<FilterChips
					label="State"
					onChange={(next) =>
						setFilters({ sort: sortFor(kind, next), state: next })
					}
					options={stateOptions}
					value={state}
				/>
				{filters.author ? (
					<AuthorFilterChip
						loading={loading}
						onClear={() => setFilters({ author: "" })}
						person={data?.filterAuthor ?? null}
					/>
				) : null}
				<SortSelect
					onChange={(next) => setFilters({ sort: next })}
					options={sorts.map((value) => ({ label: SORT_LABEL[value], value }))}
					value={sort}
				/>
			</FilterBar>
			<FilterBar>
				<label
					className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm"
					htmlFor={`from-${id}`}
				>
					Written from
					<Input
						className="h-9 w-40 text-foreground tabular-nums"
						id={`from-${id}`}
						max={to || undefined}
						onChange={(e) => setFilters({ from: e.target.value })}
						type="date"
						value={from}
					/>
				</label>
				<label
					className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm"
					htmlFor={`to-${id}`}
				>
					to
					<Input
						className="h-9 w-40 text-foreground tabular-nums"
						id={`to-${id}`}
						min={from || undefined}
						onChange={(e) => setFilters({ to: e.target.value })}
						type="date"
						value={to}
					/>
				</label>
				<span className="text-muted-foreground text-xs">Days in {place}</span>
				{from || to ? (
					<Button
						onClick={() => setFilters({ from: "", to: "" })}
						size="sm"
						variant="ghost"
					>
						Clear dates
					</Button>
				) : null}
			</FilterBar>
		</>
	);
}
