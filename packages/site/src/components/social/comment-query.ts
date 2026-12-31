// The replies under a post, under one comment on its own page (#1416), or on a
// page that is no post (#1636). One query for the list, its sort bar and the
// counts, so they share a request.
import type { CommentPageType } from "@hype/contracts/comment-pages";
import type { ReplyRules } from "@hype/contracts/social";
import type {
	QueryClient,
	QueryFunctionContext,
	QueryKey,
} from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { pageCommentsKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import type { FeedComment, ReplyThread } from "./types";

export const COMMENTS_KEY = ["social", "comments"] as const;

/** Without the live stream, a page's comments are asked for this often. */
const PAGE_POLL_MS = 30_000;

/**
 * The thread of a page that is no post, wherever a post's id is asked for:
 * "map/koth_harvest". A post's id has no slash.
 */
export const pageThread = (type: CommentPageType, id: number | string) =>
	`${type}/${encodeURIComponent(String(id))}`;

const isPageThread = (thread: string) => thread.includes("/");

/** Where the comments of a thread are read and written. */
export const commentsPath = (thread: string) =>
	isPageThread(thread)
		? `/api/social/pages/${thread}/comments`
		: `/api/social/posts/${thread}/comments`;

/** `id`: the post, the page's thread, or the comment whose page it is. */
export const commentsKey = (id: string) =>
	isPageThread(id) ? pageCommentsKey(id) : ([...COMMENTS_KEY, id] as const);

/**
 * A comment is in its post's list and in the one of every comment above it:
 * after a change in one of them, each is read again the next time it opens.
 */
export function readListsAgain(queryClient: QueryClient, postId: string) {
	for (const queryKey of [COMMENTS_KEY, commentsKey(postId)]) {
		queryClient.invalidateQueries({ queryKey, refetchType: "none" });
	}
}

/** The list is not there yet, or is being read: a new comment stops that. */
export function isListDue(queryClient: QueryClient, queryKey: QueryKey) {
	const state = queryClient.getQueryState(queryKey);
	return state?.data === undefined || state.fetchStatus !== "idle";
}

/**
 * Reads the list that a new comment stopped, or that was never there. With
 * nothing in it (the comment was refused) it loads as if just opened, so a
 * list that cannot be read says so and not "No comments".
 */
export function readDueList(queryClient: QueryClient, queryKey: QueryKey) {
	const list = queryClient.getQueryData<CommentsData>(queryKey);
	return list?.items.length
		? queryClient.invalidateQueries({ exact: true, queryKey })
		: queryClient.resetQueries({ exact: true, queryKey });
}

export interface CommentsData {
	/** Whom of the writers the viewer follows. */
	following?: string[];
	items: FeedComment[];
	/** Where the older comments go on; none: they are all here (#4471). */
	nextCursor?: string | null;
	/** How many pages of them are in the list (unset: the newest only). */
	pages?: number;
	/** Who may reply here and whether replies wait for approval (#788). */
	rules?: ReplyRules;
}

/** The newest comments, or the newest before `cursor`. */
async function readPage(
	postId: string,
	focusId?: string,
	cursor?: string
): Promise<CommentsData> {
	if (!focusId) {
		return api.get<CommentsData>(commentsPath(postId), { cursor });
	}
	const { following, nextCursor, replies, rules } = await api.get<ReplyThread>(
		`/api/social/comments/${focusId}`,
		{ cursor }
	);
	return { following, items: replies, nextCursor, rules };
}

/** As the server lists them: oldest first, the held ones last. */
const inOrder = (a: FeedComment, b: FeedComment) =>
	Number(a.awaitingApproval ?? false) - Number(b.awaitingApproval ?? false) ||
	a.createdAt.localeCompare(b.createdAt) ||
	a.id.localeCompare(b.id);

/**
 * The list with the next page of older comments. A comment that is on both,
 * because newer ones answer it, stays once, as the list has it.
 */
export function withOlder(
	data: CommentsData,
	older: CommentsData
): CommentsData {
	const byId = new Map([...older.items, ...data.items].map((c) => [c.id, c]));
	return {
		...data,
		following: [
			...new Set([...(data.following ?? []), ...(older.following ?? [])]),
		],
		items: [...byId.values()].sort(inOrder),
		nextCursor: older.nextCursor,
		pages: (data.pages ?? 1) + 1,
	};
}

/**
 * Puts the next page of older comments into the list; with `until`, as many
 * as it takes to have that comment, for a link to it.
 */
export async function loadOlder(
	queryClient: QueryClient,
	postId: string,
	focusId: string | undefined,
	until: string | null
) {
	const { queryKey } = commentsQuery(postId, focusId);
	const list = queryClient.getQueryData<CommentsData>(queryKey);
	const has = (data: CommentsData) => data.items.some((c) => c.id === until);
	let cursor = list && !has(list) ? list.nextCursor : null;
	while (cursor) {
		// biome-ignore lint/performance/noAwaitInLoops: each page says where the next one starts
		const older = await readPage(postId, focusId, cursor);
		queryClient.setQueryData<CommentsData>(
			queryKey,
			(old) => old && withOlder(old, older)
		);
		cursor = until && !has(older) ? older.nextCursor : null;
	}
}

/** `focusId`: only what is below that comment. */
export const commentsQuery = (postId: string, focusId?: string) => ({
	queryFn: async ({
		client,
		queryKey,
	}: QueryFunctionContext): Promise<CommentsData> => {
		// Read again as far back as the viewer went.
		const wanted = () =>
			client.getQueryData<CommentsData>(queryKey)?.pages ?? 1;
		let data = await readPage(postId, focusId);
		while (data.nextCursor && (data.pages ?? 1) < wanted()) {
			data = withOlder(
				data,
				// biome-ignore lint/performance/noAwaitInLoops: each page says where the next one starts
				await readPage(postId, focusId, data.nextCursor)
			);
		}
		return data;
	},
	queryKey: commentsKey(focusId ?? postId),
	// New comments on a page show up without a reload.
	refetchInterval: livePoll<CommentsData>(
		!focusId && isPageThread(postId) ? PAGE_POLL_MS : false
	),
});
