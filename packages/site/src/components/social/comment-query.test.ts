import { expect, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";

import {
	type CommentsData,
	commentsKey,
	isListDue,
	readDueList,
	readListsAgain,
	withOlder,
} from "./comment-query";
import type { FeedComment } from "./types";

const lists = (...ids: string[]) => {
	const client = new QueryClient();
	for (const id of ids) {
		client.setQueryData(commentsKey(id), { items: [] });
	}
	return {
		client,
		old: () =>
			ids.filter(
				(id) => client.getQueryState(commentsKey(id))?.isInvalidated === true
			),
	};
};

test("a change on a comment's page reaches the post and the comments above", () => {
	const { client, old } = lists("post", "comment", "map/koth_harvest");
	expect(old()).toEqual([]);
	readListsAgain(client, "post");
	expect(old()).toEqual(["post", "comment"]);
});

const said = (id: string, at: number, held = false) =>
	({
		awaitingApproval: held || undefined,
		createdAt: new Date(at).toISOString(),
		id,
	}) as FeedComment;

test("older comments go above the ones that are here, each once", () => {
	const newest = {
		following: ["ann"],
		// "top" is older than its page: a newer reply answers it.
		items: [said("top", 1), said("d", 4), said("e", 5), said("held", 2, true)],
		nextCursor: "more",
	};
	const list = withOlder(newest, {
		following: ["ann", "bob"],
		items: [said("top", 1), said("b", 2), said("c", 3)],
		nextCursor: "rest",
	});
	expect(list.items.map((c) => c.id)).toEqual([
		"top",
		"b",
		"c",
		"d",
		"e",
		"held",
	]);
	expect(list).toMatchObject({
		following: ["ann", "bob"],
		nextCursor: "rest",
		pages: 2,
	});
	const all = withOlder(list, { items: [said("a", 0)], nextCursor: null });
	expect(all.items[0]?.id).toBe("a");
	expect(all).toMatchObject({ nextCursor: null, pages: 3 });
});

/** An open list, and a comment sent into it before its first answer. */
async function sentEarly(refused: boolean) {
	const client = new QueryClient();
	const queryKey = commentsKey("post");
	let answers: CommentsData | null = null;
	const close = new QueryObserver<CommentsData>(client, {
		queryFn: () =>
			answers ?? new Promise<CommentsData>(() => undefined /* still loading */),
		queryKey,
	}).subscribe(() => undefined);
	expect(isListDue(client, queryKey)).toBe(true);
	await client.cancelQueries({ queryKey });
	client.setQueryData<CommentsData>(queryKey, {
		items: refused ? [] : [said("mine", 9)],
	});
	answers = {
		items: [said("theirs", 1), ...(refused ? [] : [said("mine", 9)])],
		nextCursor: "more",
	};
	await readDueList(client, queryKey);
	close();
	return {
		due: isListDue(client, queryKey),
		list: client.getQueryData<CommentsData>(queryKey),
	};
}

test("a comment sent before the list was there does not hide the others", async () => {
	const { due, list } = await sentEarly(false);
	expect(list?.items.map((c) => c.id)).toEqual(["theirs", "mine"]);
	expect(list?.nextCursor).toBe("more");
	expect(due).toBe(false);
});

test("nor does one that was refused", async () => {
	const { list } = await sentEarly(true);
	expect(list?.items.map((c) => c.id)).toEqual(["theirs"]);
});

test("the comments of a page that is no post are read again too", () => {
	const { client, old } = lists(
		"map/koth_harvest",
		"comment",
		"map/cp_dustbowl"
	);
	readListsAgain(client, "map/koth_harvest");
	expect(old()).toEqual(["map/koth_harvest", "comment"]);
});
