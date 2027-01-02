"use client";

import { type ReactNode, useEffect, useRef } from "react";

import { type Entry, isNewsEntry, isOwn } from "./feed-entries";
import { NewsGroup } from "./news/news-group";
import { groupNewsRuns } from "./news/news-logic";
import type { NewsPost } from "./news/types";
import { ThreadCard } from "./thread-card";
import type { FeedPost } from "./types";

/** Starts watching a row; returns the way to stop. */
export type WatchRow = (row: HTMLElement) => () => void;

/**
 * A row whose place in the list is known: from the time of its newest post,
 * `at`, to that of its oldest. It is read by who has it on the screen
 * (`watch`), and a jump stops under the feed's bar.
 */
function PlacedRow({
	at,
	children,
	to,
	watch,
}: {
	at: string;
	children: ReactNode;
	to: string;
	/** Absent for the reader's own post: that is no reading. */
	watch?: WatchRow;
}) {
	const row = useRef<HTMLDivElement>(null);
	useEffect(
		() => (row.current && watch ? watch(row.current) : undefined),
		[watch]
	);
	return (
		<div
			className="scroll-mt-[calc(var(--feed-top,0px)+4.25rem)] rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
			data-at={at}
			data-to={to}
			ref={row}
		>
			{children}
		</div>
	);
}

/**
 * The feed's rows. Three or more news posts in a row fold into one group;
 * who asks for News (`unfolded`) gets every post in full. A list with places
 * (`watch`) has what stands for each mark in it (`marks`).
 */
export function FeedRows({
	entries,
	marks,
	renderPost,
	unfolded,
	viewerId,
	watch,
}: {
	entries: Entry[];
	marks: Record<"gap" | "seen", ReactNode>;
	renderPost: (post: FeedPost) => ReactNode;
	unfolded: boolean;
	viewerId: string | undefined;
	watch?: WatchRow;
}) {
	const placed = (key: string, row: ReactNode, ends: Entry[]) => {
		const [first] = ends;
		return watch && first ? (
			<PlacedRow
				at={first.at}
				key={key}
				to={ends.at(-1)?.at ?? first.at}
				watch={isOwn(first, viewerId) ? undefined : watch}
			>
				{row}
			</PlacedRow>
		) : (
			row
		);
	};
	const rows = groupNewsRuns(
		entries,
		isNewsEntry,
		unfolded ? Number.POSITIVE_INFINITY : undefined
	);
	return rows.map((row) => {
		if (row.kind === "group") {
			// Only news posts get here (see isNewsEntry).
			const posts = row.entries.flatMap((e) =>
				e.kind === "post" ? [e.post as NewsPost] : []
			);
			const key = `n${posts[0]?.id}`;
			return placed(
				key,
				<NewsGroup key={key} posts={posts} renderPost={renderPost} />,
				row.entries
			);
		}
		const { entry } = row;
		if (entry.kind === "mark") {
			return marks[entry.mark];
		}
		if (entry.kind === "thread") {
			const key = `t${entry.thread.id}`;
			return placed(key, <ThreadCard key={key} thread={entry.thread} />, [
				entry,
			]);
		}
		return placed(entry.post.id, renderPost(entry.post), [entry]);
	});
}

/** The first row at or below this time: the one the reader stopped at. */
export const rowAt = (
	feed: HTMLElement | null,
	time: string
): HTMLElement | undefined =>
	[...(feed?.querySelectorAll<HTMLElement>("[data-to]") ?? [])].find(
		(row) => (row.dataset.to ?? "") <= time
	);
