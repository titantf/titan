"use client";

import dynamic from "next/dynamic";
import { ListSkeleton } from "../content/parts";
import type { FilterOption } from "../kit/controls";
import { FilterChips } from "../kit/controls";
import { useUrlFilters } from "../kit/use-url-filters";
import type { ForumView } from "./forum-shared";
import { FORUM_FILTERS, viewOf } from "./forum-shared";
import { ThreadsView } from "./threads-view";

/*
 * Threads is the view staff open the page on; Replies and Categories are
 * chunks of their own (still rendered on the server when the address asks
 * for them), loaded when staff switch to them.
 */
const RepliesView = dynamic(
	() => import("./replies-view").then((m) => m.RepliesView),
	{ loading: () => <ListSkeleton /> }
);
const CategoriesView = dynamic(
	() => import("./categories-view").then((m) => m.CategoriesView),
	{ loading: () => <ListSkeleton /> }
);

const VIEWS: FilterOption<ForumView>[] = [
	{ label: "Threads", value: "threads" },
	{ label: "Replies", value: "replies" },
	{ label: "Categories", value: "categories" },
];

/**
 * Forum manager: threads, replies and categories. The view is in the address
 * bar (`view`); each view keeps its own filters there too. Changing the view
 * starts it with its default filters (the author filter stays, so a player's
 * threads and replies are one click apart).
 */
export function ForumManager({
	viewerId,
	canManageCategories,
}: {
	viewerId: string;
	/** Admin and up: add, edit, delete and reorder categories. */
	canManageCategories: boolean;
}) {
	const [filters, setFilters] = useUrlFilters(FORUM_FILTERS);
	const view = viewOf(filters.view);
	return (
		<>
			<FilterChips
				label="View"
				onChange={(next) =>
					setFilters({
						category: "",
						q: "",
						sort: "",
						state: "",
						thread: "",
						view: next,
					})
				}
				options={VIEWS}
				value={view}
			/>
			{view === "threads" ? <ThreadsView viewerId={viewerId} /> : null}
			{view === "replies" ? <RepliesView viewerId={viewerId} /> : null}
			{view === "categories" ? (
				<CategoriesView canManage={canManageCategories} />
			) : null}
		</>
	);
}
