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
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { FileTextIcon, SearchXIcon } from "lucide-react";
import type { ReactNode } from "react";

import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { ReleasesNotice } from "@/components/updates/releases-notice";
import { api } from "@/lib/api-client";

import {
	FilterBar,
	FilterChips,
	type FilterOption,
	SearchField,
	SortSelect,
} from "../kit/controls";
import { EmptyState, Panel } from "../kit/surface";
import { ListError, ListSkeleton } from "./list-state";
import {
	type NewsFilters,
	postSortOf,
	postSortOptions,
	type SetNewsFilters,
} from "./news-filters";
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
	all: (noun) => `No ${noun}s`,
	draft: () => "No drafts",
	published: () => "Nothing is published",
};

/** The loaded posts; the action column only for those who may manage the blog. */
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
						<TableHead className="hidden md:table-cell">Published</TableHead>
						<TableHead className="hidden text-right md:table-cell">
							Views
						</TableHead>
						<TableHead className="hidden lg:table-cell">Author</TableHead>
						{canManage && kind === "blog" ? (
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

/** What an empty list says: nobody writes patch notes any more. */
function emptyHint(kind: StaffPostKind, canManage: boolean): string {
	if (kind === "patches") {
		return "Patch notes are an archive. Nothing new is added here.";
	}
	return canManage
		? "Write a blog post. It stays a draft until you publish it."
		: "An admin writes and publishes blog posts. They show up here.";
}

/** No post in this state at all; managers of the blog get the New link. */
function NoPosts({
	canManage,
	kind,
	newAction,
	state,
}: {
	canManage: boolean;
	kind: StaffPostKind;
	newAction: ReactNode;
	state: StaffPostFilter;
}) {
	return (
		<EmptyState
			action={canManage ? newAction : null}
			hint={emptyHint(kind, canManage)}
			icon={FileTextIcon}
			title={EMPTY[state](postNoun(kind))}
		/>
	);
}

/**
 * Blog posts or patch notes for staff: published and drafts, searched by
 * title, sorted, optionally only the pinned ones. Mods and up may look;
 * publishing, pinning and editing a blog post need admin and up
 * (`canManage`), so a moderator gets no action column. Patch notes are a
 * read-only archive (#1421): nobody gets one.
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
	const sort = postSortOf(kind, filters.sort);
	const pinned = filters.pinned === "1";
	const { q } = filters;
	const [search, setSearch] = useSearchText(q, (next) =>
		setFilters({ q: next })
	);
	const noun = postNoun(kind);
	const query = useInfiniteQuery({
		getNextPageParam: (last: StaffPostList) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<StaffPostList>(`/api/social/staff/${kind}`, {
				limit: LIMIT,
				page: pageParam,
				pinned: pinned ? 1 : undefined,
				q: q || undefined,
				sort,
				state,
			}),
		queryKey: [...postsKey(kind), state, q, sort, pinned],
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
			<ListError
				error={query.error}
				onRetry={() => query.refetch()}
				title={`Could not load the ${noun}s`}
			/>
		) : (
			<ListSkeleton />
		);
	} else if (items.length === 0 && narrowed) {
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
	} else if (items.length === 0) {
		body = (
			<NoPosts
				canManage={canManage}
				kind={kind}
				newAction={newAction}
				state={state}
			/>
		);
	} else {
		body = (
			<>
				<PostsTable canManage={canManage} items={items} kind={kind} />
				<InfiniteEnd count={items.length} noun={`${noun}s`} query={query} />
			</>
		);
	}

	return (
		<>
			{kind === "patches" ? (
				<ReleasesNotice />
			) : (
				<p className="rounded-lg bg-tint px-3 py-2 text-muted-foreground text-sm">
					{canManage
						? "There is no delete. Unpublish a post to take it down: the text is kept as a draft."
						: "You can read this list. Publishing, pinning and editing need an admin."}
				</p>
			)}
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
