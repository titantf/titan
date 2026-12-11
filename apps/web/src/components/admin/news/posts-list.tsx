"use client";

import type {
	StaffPostFilter,
	StaffPostKind,
	StaffPostList,
} from "@hype/contracts/staff-events-news";
import { Button } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FileTextIcon, SearchXIcon } from "lucide-react";
import type { ReactNode } from "react";

import { api } from "@/lib/api-client";
import type { FilterOption } from "../kit/controls";
import {
	FilterBar,
	FilterChips,
	Pager,
	SearchField,
	SortSelect,
} from "../kit/controls";
import { EmptyState, Panel } from "../kit/surface";
import { pageOf } from "../kit/use-url-filters";
import { ListError, ListSkeleton } from "./list-state";
import type { NewsFilters, SetNewsFilters } from "./news-filters";
import { postSortOf, postSortOptions } from "./news-filters";
import { PostRow } from "./post-row";
import { postNoun, postsKey } from "./post-words";
import { ToggleChip } from "./toggle-chip";
import { useSearchText } from "./use-search";

const LIMIT = 25;

const STATES: { label: string; value: StaffPostFilter }[] = [
	{ label: "All", value: "all" },
	{ label: "Published", value: "published" },
	{ label: "Drafts", value: "draft" },
];

const isState = (value: string): value is StaffPostFilter =>
	STATES.some((s) => s.value === value);

const EMPTY: Record<StaffPostFilter, (noun: string) => string> = {
	all: (noun) => `No ${noun}s yet`,
	draft: () => "No drafts",
	published: () => "Nothing is published",
};

/** One page of posts; the action column only for those who may manage. */
function PostsTable({
	canManage,
	items,
	kind,
}: {
	canManage: boolean;
	items: StaffPostList["items"];
	kind: StaffPostKind;
}) {
	return (
		<Panel flush>
			<Table aria-label={kind === "blog" ? "Blog posts" : "Patch notes"}>
				<TableHeader>
					<TableRow>
						<TableHead className="pl-3">
							{kind === "blog" ? "Post" : "Patch"}
						</TableHead>
						<TableHead>State</TableHead>
						<TableHead className="hidden md:table-cell">
							Published (UTC)
						</TableHead>
						<TableHead className="hidden text-right md:table-cell">
							Views
						</TableHead>
						<TableHead className="hidden lg:table-cell">Author</TableHead>
						{canManage ? (
							<TableHead className="pr-3">
								<span className="sr-only">Actions</span>
							</TableHead>
						) : null}
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((row) => (
						<PostRow canManage={canManage} key={row.id} kind={kind} row={row} />
					))}
				</TableBody>
			</Table>
		</Panel>
	);
}

/** Nothing matches the search or the pinned filter. */
function NoMatchingPosts({
	noun,
	onClear,
	pinned,
	q,
}: {
	noun: string;
	onClear: () => void;
	pinned: boolean;
	q: string;
}) {
	return (
		<EmptyState
			action={
				<Button onClick={onClear} size="sm" variant="secondary">
					Clear search and filters
				</Button>
			}
			hint="Check the spelling, try another state, or clear the search and the pinned filter."
			icon={SearchXIcon}
			title={
				q
					? `No ${pinned ? "pinned " : ""}${noun} matches “${q}” here`
					: `No pinned ${noun}s here`
			}
		/>
	);
}

/** No post in this state at all; managers get the New link. */
function NoPosts({
	canManage,
	newAction,
	noun,
	state,
}: {
	canManage: boolean;
	newAction: ReactNode;
	noun: string;
	state: StaffPostFilter;
}) {
	return (
		<EmptyState
			action={canManage ? newAction : null}
			hint={
				canManage
					? `Write a ${noun}. It stays a draft until you publish it.`
					: `An admin writes and publishes ${noun}s. They show up here.`
			}
			icon={FileTextIcon}
			title={EMPTY[state](noun)}
		/>
	);
}

/**
 * Blog posts or patch notes for staff: published and drafts, searched by
 * title, sorted, optionally only the pinned ones. Mods and up may look;
 * publishing, pinning and editing need admin and up (`canManage`), so a
 * moderator gets no action column.
 */
export function PostsList({
	canManage,
	filters,
	kind,
	newAction,
	setFilters,
}: {
	canManage: boolean;
	filters: NewsFilters;
	kind: StaffPostKind;
	/** The "New …" link, repeated in the empty state. */
	newAction: ReactNode;
	setFilters: SetNewsFilters;
}) {
	const state: StaffPostFilter = isState(filters.state) ? filters.state : "all";
	const page = pageOf(filters.page);
	const sort = postSortOf(kind, filters.sort);
	const pinned = filters.pinned === "1";
	const { q } = filters;
	const [search, setSearch] = useSearchText(q, (next) =>
		setFilters({ q: next })
	);
	const noun = postNoun(kind);
	const query = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<StaffPostList>(`/api/social/staff/${kind}`, {
				limit: LIMIT,
				page,
				pinned: pinned ? 1 : undefined,
				q: q || undefined,
				sort,
				state,
			}),
		queryKey: [...postsKey(kind), state, q, sort, pinned, page],
	});
	const { data } = query;
	const options: FilterOption<StaffPostFilter>[] = STATES.map((s) => ({
		...s,
		count: data?.counts[s.value],
	}));
	const narrowed = Boolean(q) || pinned;

	let body: ReactNode;
	if (!data) {
		body = query.isError ? (
			<ListError
				error={query.error}
				onRetry={() => query.refetch()}
				title={`Could not load the ${noun}s`}
			/>
		) : (
			<ListSkeleton />
		);
	} else if (data.items.length === 0 && narrowed) {
		body = (
			<NoMatchingPosts
				noun={noun}
				onClear={() => {
					setSearch("");
					setFilters({ pinned: "", q: "" });
				}}
				pinned={pinned}
				q={q}
			/>
		);
	} else if (data.items.length === 0) {
		body = (
			<NoPosts
				canManage={canManage}
				newAction={newAction}
				noun={noun}
				state={state}
			/>
		);
	} else {
		body = (
			<>
				<PostsTable canManage={canManage} items={data.items} kind={kind} />
				<Pager
					limit={data.limit}
					noun={noun}
					onPage={(next) => setFilters({ page: String(next) })}
					page={data.page}
					pages={data.pages}
					total={data.total}
				/>
			</>
		);
	}

	return (
		<>
			<p className="rounded-lg bg-tint px-3 py-2 text-muted-foreground text-sm">
				{canManage
					? "There is no delete. Unpublish a post to take it down: the text is kept as a draft."
					: "You can read this list. Publishing, pinning and editing need an admin."}
			</p>
			<FilterBar>
				<SearchField
					label={`Search ${noun}s`}
					onChange={setSearch}
					placeholder={
						kind === "blog" ? "Search by title" : "Search by title or number"
					}
					value={search}
				/>
				<FilterChips
					label="State"
					onChange={(next) => setFilters({ state: next })}
					options={options}
					value={state}
				/>
				<ToggleChip
					onChange={(on) => setFilters({ pinned: on ? "1" : "" })}
					pressed={pinned}
				>
					Pinned only
				</ToggleChip>
				<SortSelect
					onChange={(next) =>
						setFilters({ sort: next === "newest" ? "" : next })
					}
					options={postSortOptions(kind)}
					value={sort}
				/>
			</FilterBar>
			{body}
		</>
	);
}
