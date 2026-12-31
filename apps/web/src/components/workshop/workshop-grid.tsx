"use client";

import { InfiniteEnd } from "@/components/site/infinite-list";
import { TodoMark } from "@/components/site/section-count";
import { NewHere } from "@/components/site/section-visit";
import { useEndless } from "@/components/site/use-endless";
import { longList } from "@/lib/long-list";

import { SubmissionCard } from "./submission-card";
import type { WorkshopList, WorkshopListItem } from "./types";
import { workshopHref } from "./workshop-href";

/** The pictures on a phone's first screen, asked for with the page (#1459). */
const FIRST_SCREEN = 4;

/**
 * The workshop's submission grid (#873): the server renders the first page,
 * the next pages load as the end of the grid nears the screen.
 */
export function WorkshopGrid({
	first,
	query,
}: {
	first: WorkshopList;
	/** The URL's filters and sort, without the page. */
	query: Record<string, string>;
}) {
	const { items, lastPage, list } = useEndless({
		first,
		key: (item: WorkshopListItem) => item.id,
		path: "/api/workshop/submissions",
		query,
		queryKey: ["workshop", "submissions"],
	});
	// A plain link to the next page, so "Load more" works before the script.
	const next = new URLSearchParams(query);
	next.set("page", String((lastPage?.page ?? first.page) + 1));
	return (
		<>
			<div
				className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4"
				data-long-list="cards"
				ref={longList}
			>
				{items.map((item, index) => (
					<SubmissionCard
						item={item}
						key={item.id}
						note={
							<>
								<TodoMark id={item.id} kinds={["mission-changes"]} />
								<NewHere id={item.id} />
							</>
						}
						priority={index < FIRST_SCREEN}
					/>
				))}
			</div>
			<InfiniteEnd
				count={items.length}
				nextHref={workshopHref(next)}
				noun="submissions"
				query={list}
				skeletonClassName="h-64 rounded-xl"
			/>
		</>
	);
}
