/// <reference types="bun" />
import { expect, test } from "bun:test";
import {
	type InfiniteData,
	InfiniteQueryObserver,
	QueryClient,
	type QueryKey,
} from "@tanstack/react-query";

import {
	GROUP_CHATS_KEY,
	groupChatKey,
	MESSAGES_KEY,
} from "@/lib/live/query-keys";

import { type MessagePage, showSent } from "./sent-message";

interface Line {
	id: string;
}
type Page = MessagePage<Line>;

const page = (...ids: string[]): Page => ({
	emotes: {},
	items: ids.map((id) => ({ id })),
});

/** Lets invalidations, fetches and TanStack's batched notifications finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** An open conversation whose reads are answered by hand. */
function open(queryKey: QueryKey) {
	const client = new QueryClient();
	const answers: ((read: Page) => void)[] = [];
	const observer = new InfiniteQueryObserver(client, {
		getNextPageParam: () => undefined,
		initialData: { pageParams: [undefined], pages: [page("old")] },
		initialPageParam: undefined as number | undefined,
		queryFn: () => new Promise<Page>((resolve) => answers.push(resolve)),
		queryKey,
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const stop = observer.subscribe(() => undefined);
	return {
		answers,
		client,
		ids: () =>
			client
				.getQueryData<InfiniteData<Page>>(queryKey)
				?.pages.flatMap(({ items }) => items.map(({ id }) => id)),
		stop,
	};
}

const CHATS: [name: string, listKey: QueryKey, queryKey: QueryKey][] = [
	["a group", GROUP_CHATS_KEY, [...groupChatKey("a"), "messages"]],
	["a player", MESSAGES_KEY, [...MESSAGES_KEY, "with", "1"]],
];

for (const [name, listKey, queryKey] of CHATS) {
	test(`with ${name}, sending keeps a message that arrives meanwhile`, async () => {
		const chat = open(queryKey);
		// The live hint of somebody else's message starts a refresh.
		chat.client.invalidateQueries({ queryKey });
		await settle();
		expect(chat.answers).toHaveLength(1);

		// The answer to the viewer's own message is faster than that refresh.
		await showSent<Line, Page>(
			chat.client,
			{ listKey, queryKey },
			{ emotes: {}, id: "mine" }
		);
		expect(chat.ids()).toEqual(["mine", "old"]);
		await settle();

		// Read again, once.
		expect(chat.answers).toHaveLength(2);
		chat.answers[1]?.(page("mine", "theirs", "old"));
		await settle();
		expect(chat.ids()).toEqual(["mine", "theirs", "old"]);
		chat.stop();
		chat.client.clear();
	});
}
