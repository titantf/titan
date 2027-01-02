"use client";

// The way back to where the reader left off (#6991). The list goes on from the
// newest posts as always (`top`); what the reader jumps to is read from its own
// time on (`below`), so it is there at once, however far down it is. The pages
// between the two are read along, up to BETWEEN_MAX posts; what is missing
// then is a row in the list that reads more with each tap.
import {
	type InfiniteData,
	type UseInfiniteQueryResult,
	useInfiniteQuery,
	useQueryClient,
} from "@tanstack/react-query";
import {
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";

import { isLite } from "@/lib/a11y";
import { rowAt } from "./feed-rows";
import { errorToast } from "./feedback";
import { holdPlace, jumpTop } from "./hold-place";
import type { FeedPage } from "./types";

/** Posts read at most on the way to the place; none in low performance mode. */
const BETWEEN_MAX = 300;
/** How long pictures and pages that come in may not move the place. */
const HOLD_MS = 2000;

type Pages = InfiniteData<FeedPage>;

/**
 * Where each list was jumped to, by its key: Back from a post shows the same
 * rows. As long as the page lives, like the posts themselves.
 */
let remembered: Readonly<Record<string, string | undefined>> = {};

/** Is this list read up to a place further down? */
export const isJumped = (listKey: readonly string[]): boolean =>
	Boolean(remembered[listKey.join(" ")]);

const focusRow = (row: HTMLElement | undefined) => {
	if (row) {
		row.tabIndex = -1;
		row.focus({ preventScroll: true });
	}
};

const oldestOf = (data: Pages | undefined): string | undefined => {
	const page = data?.pages.findLast(({ items }) => items.length > 0);
	const post = page?.items.at(-1);
	return post?.repost?.at ?? post?.createdAt;
};

export function useFeedJump({
	feed,
	keepMs,
	listKey,
	onArrive,
	read,
	top,
}: {
	/** The element that holds the rows. */
	feed: RefObject<HTMLElement | null>;
	keepMs: number;
	listKey: readonly string[];
	onArrive: () => void;
	/** A page from a cursor on, or from a time on. */
	read: (page: { at?: string; cursor?: string }) => Promise<FeedPage>;
	top: UseInfiniteQueryResult<Pages>;
}) {
	const queryClient = useQueryClient();
	const id = listKey.join(" ");
	const [froms, setFroms] = useState(remembered);
	const from = froms[id];
	const setFrom = useCallback(
		(at: string | undefined) => {
			remembered = { ...remembered, [id]: at };
			setFroms(remembered);
		},
		[id]
	);
	/** The time of the row to go to, while it is not there yet. */
	const [target, setTarget] = useState<string | null>(null);

	const below = useInfiniteQuery({
		enabled: Boolean(from),
		gcTime: keepMs,
		getNextPageParam: (last: FeedPage) => last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			read(pageParam ? { cursor: pageParam } : { at: from }),
		queryKey: [...listKey, "from", from ?? ""],
	});

	const oldest = oldestOf(top.data);
	/** Posts are missing between the two parts. */
	const gap = Boolean(from && top.hasNextPage && !(oldest && oldest <= from));
	const count = top.data?.pages.reduce((n, page) => n + page.items.length, 0);
	const filling =
		gap &&
		(count ?? 0) < (isLite() ? 0 : BETWEEN_MAX) &&
		!top.isFetchNextPageError;

	// The pages between, one after the other.
	const { fetchNextPage, isFetching } = top;
	useEffect(() => {
		if (filling && !isFetching) {
			fetchNextPage();
		}
	}, [fetchNextPage, filling, isFetching]);

	const release = useRef<(() => void) | undefined>(undefined);
	useEffect(() => () => release.current?.(), []);
	/** Keeps the row of this time where it is, or brings it under the bar. */
	const hold = (time: string, jump: boolean) => {
		const list = feed.current;
		const row = rowAt(list, time);
		if (!(list && row)) {
			return;
		}
		release.current?.();
		const stop = holdPlace(
			list,
			() => rowAt(list, time),
			jump ? jumpTop(row) : row.getBoundingClientRect().top
		);
		release.current = stop;
		return { row, stop };
	};

	const loaded = Boolean(below.data) || !from;
	const arrived = useRef(onArrive);
	arrived.current = onArrive;
	useEffect(() => {
		if (!target || filling || !loaded) {
			return;
		}
		setTarget(null);
		arrived.current();
		const held = hold(target, true);
		if (held) {
			focusRow(held.row);
			window.setTimeout(held.stop, HOLD_MS);
		}
	});

	const { error } = below;
	useEffect(() => {
		if (error && target) {
			setTarget(null);
			setFrom(undefined);
			errorToast(error, "Could not go to where you left off. Try again.");
		}
	}, [error, setFrom, target]);

	/** Back to one list from the newest posts on. */
	const reset = () => {
		if (!from) {
			return;
		}
		release.current?.();
		setFrom(undefined);
		queryClient.setQueryData<Pages>(listKey, (old) =>
			old
				? {
						pageParams: old.pageParams.slice(0, 1),
						pages: old.pages.slice(0, 1),
					}
				: old
		);
		feed.current?.scrollIntoView({ behavior: "instant", block: "start" });
	};

	return {
		/** The posts from the place on; null while the list is one. */
		below: from ? below : null,
		/** Reads more of what is missing; the reader stays where they are. */
		fill: async () => {
			const held = from ? hold(from, false) : undefined;
			await fetchNextPage({ cancelRefetch: false });
			if (held) {
				window.setTimeout(held.stop, HOLD_MS);
			}
			window.requestAnimationFrame(() => {
				// The button goes with the last of the missing posts.
				if (from && document.activeElement === document.body) {
					focusRow(rowAt(feed.current, from));
				}
			});
		},
		from,
		gap,
		going: target !== null,
		/** To the row of this time. */
		jump: (time: string) => {
			setTarget(time);
			if (!rowAt(feed.current, time)) {
				setFrom(time);
			}
		},
		reset,
	};
}
