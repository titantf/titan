"use client";

import type {
	StaffPostFilter,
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
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { FileTextIcon, SearchXIcon } from "lucide-react";
import type { ReactNode } from "react";

import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { api } from "@/lib/api-client";
import { useSearchText } from "../content/use-search-text";
import {
	FilterBar,
	FilterChips,
	type FilterOption,
	SearchField,
	SortSelect,
} from "../kit/controls";
import { LoadError } from "../kit/load-error";
import { EmptyState, Panel } from "../kit/surface";
import { ListSkeleton } from "./list-state";
import {
	POST_SORT_OPTIONS,
	type PostFilters,
	postSortOf,
	type SetPostFilters,
} from "./post-filters";
import { PostRow } from "./post-row";
import { POSTS_KEY } from "./post-words";
import { ToggleChip } from "./toggle-chip";

const LIMIT = 25;

const STATES: { label: string; value: StaffPostFilter }[] = [
	{ label: "All", value: "all" },
	{ label: "Published", value: "published" },
	{ label: "Drafts", value: "draft" },
];

const isState = (value: string): value is StaffPostFilter =>
	STATES.some((s) => s.value === value);

const EMPTY: Record<StaffPostFilter, string> = {
	all: "No blog posts",
	draft: "No drafts",
	published: "Nothing is published",
};

/** The loaded posts; the action column only for those who may manage the blog. */
function PostsTable({
	canManage,
	items,
}: {
	canManage: boolean;
	items: StaffPostList["items"];
}) {
	return (
		<Panel flush>
			<Table aria-label="Blog posts">
				<TableHeader>
					<TableRow>
						<TableHead className="pl-3">Post</TableHead>
						<TableHead>State</TableHead>
						<TableHead className="hidden md:table-cell">Published</TableHead>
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
						<PostRow canManage={canManage} key={row.id} row={row} />
					))}
				</TableBody>
			</Table>
		</Panel>
	);
}

/** Nothing matches the search or the pinned filter. */
function NoMatchingPosts({
	onClear,
	pinned,
	q,
}: {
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
					? `No ${pinned ? "pinned " : ""}blog post matches “${q}” here`
					: "No pinned blog posts here"
			}
		/>
	);
}

/** No post in this state at all; managers of the blog get the New link. */
function NoPosts({
	canManage,
	newAction,
	state,
}: {
	canManage: boolean;
	newAction: ReactNode;
	state: StaffPostFilter;
}) {
	return (
		<EmptyState
			action={canManage ? newAction : null}
			hint={
				canManage
					? "Write a blog post. It stays a draft until you publish it."
					: "An admin writes and publishes blog posts. They show up here."
			}
			icon={FileTextIcon}
			title={EMPTY[state]}
		/>
	);
}

/**
 * Blog posts for staff: published and drafts, searched by title, sorted,
 * optionally only the pinned ones. Mods and up may look; publishing, pinning
 * and editing need admin and up (`canManage`), so a moderator gets no action
 * column.
 */
export function PostsList({
	canManage,
	filters,
	newAction,
	setFilters,
}: {
	canManage: boolean;
	filters: PostFilters;
	/** The "New …" link, repeated in the empty state. */
	newAction: ReactNode;
	setFilters: SetPostFilters;
}) {
	const state: StaffPostFilter = isState(filters.state) ? filters.state : "all";
	const sort = postSortOf(filters.sort);
	const pinned = filters.pinned === "1";
	const { q } = filters;
	const [search, setSearch] = useSearchText(q, (next) =>
		setFilters({ q: next })
	);
	const query = useInfiniteQuery({
		getNextPageParam: (last: StaffPostList) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<StaffPostList>("/api/social/staff/blog", {
				limit: LIMIT,
				page: pageParam,
				pinned: pinned ? 1 : undefined,
				q: q || undefined,
				sort,
				state,
			}),
		queryKey: [...POSTS_KEY, state, q, sort, pinned],
	});
	const data = query.data?.pages[0];
	const items = uniqueItems(query.data?.pages, (row) => row.id);
	const options: FilterOption<StaffPostFilter>[] = STATES.map((s) => ({
		...s,
		count: data?.counts[s.value],
	}));
	const narrowed = Boolean(q) || pinned;

	let body: ReactNode;
	if (!data) {
		body = query.isError ? (
			<LoadError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Could not load the blog posts"
			/>
		) : (
			<ListSkeleton />
		);
	} else if (items.length === 0 && narrowed) {
		body = (
			<NoMatchingPosts
				onClear={() => {
					setSearch("");
					setFilters({ pinned: "", q: "" });
				}}
				pinned={pinned}
				q={q}
			/>
		);
	} else if (items.length === 0) {
		body = (
			<NoPosts canManage={canManage} newAction={newAction} state={state} />
		);
	} else {
		body = (
			<>
				<PostsTable canManage={canManage} items={items} />
				<InfiniteEnd count={items.length} noun="blog posts" query={query} />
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
					label="Search blog posts"
					onChange={setSearch}
					placeholder="Search by title"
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
					options={POST_SORT_OPTIONS}
					value={sort}
				/>
			</FilterBar>
			{body}
		</>
	);
}
