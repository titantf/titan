/// <reference types="bun" />
import { afterEach, expect, test } from "bun:test";
import { InfiniteQueryObserver, QueryClient } from "@tanstack/react-query";

import { type Asked, askedAt, olderStep } from "./older-step";

interface Page {
	ids: string[];
	/** Where the next older page starts; null: this is the oldest. */
	older: number | null;
}

interface Read {
	fail: (error: Error) => void;
	/** Undefined: the newest page. */
	from: number | undefined;
	give: (page: Page) => void;
}

const KEY = ["a-conversation"];

/** Lets invalidations, fetches and the driver below come to rest. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const open: (() => void)[] = [];
afterEach(() => {
	for (const close of open.splice(0)) {
		close();
	}
});

/**
 * An open conversation whose reads are answered by hand. `press` is the button
 * above the oldest message; every change is then followed as `OlderMessages`
 * does in its effect.
 */
function conversation() {
	const client = new QueryClient();
	const reads: Read[] = [];
	const first: Page = { ids: ["5", "4"], older: 4 };
	const observer = new InfiniteQueryObserver(client, {
		getNextPageParam: (last: Page) => last.older,
		initialData: { pageParams: [undefined], pages: [first] },
		initialPageParam: undefined as number | undefined,
		queryFn: ({ pageParam }) =>
			new Promise<Page>((give, fail) => {
				reads.push({ fail, from: pageParam, give });
			}),
		queryKey: KEY,
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
	});
	let asked: Asked | null = null;
	const follow = () => {
		const query = observer.getCurrentResult();
		const step = asked ? olderStep(asked, query) : "done";
		if (step === "done") {
			asked = null;
		} else if (step === "ask") {
			query.fetchNextPage({ cancelRefetch: false });
		}
	};
	const stop = observer.subscribe(() => {
		setTimeout(follow, 0);
	});
	open.push(() => {
		stop();
		client.clear();
	});
	return {
		ids: () => observer.getCurrentResult().data?.pages.flatMap((p) => p.ids),
		/** A live hint: somebody wrote, so the conversation is read again. */
		liveHint: async () => {
			client.invalidateQueries({ queryKey: KEY });
			await settle();
		},
		press: async () => {
			asked = askedAt(observer.getCurrentResult());
			follow();
			await settle();
		},
		query: () => observer.getCurrentResult(),
		reads,
	};
}

test("a press asks for the older page", async () => {
	const chat = conversation();
	await chat.press();
	expect(chat.reads.map(({ from }) => from)).toEqual([4]);
	chat.reads[0]?.give({ ids: ["3"], older: 3 });
	await settle();
	expect(chat.ids()).toEqual(["5", "4", "3"]);
	expect(chat.reads).toHaveLength(1);
});

test("a press waits for a running refresh, whose message stays", async () => {
	const chat = conversation();
	await chat.liveHint();
	await chat.press();
	// The refresh goes on, alone.
	expect(chat.reads.map(({ from }) => from)).toEqual([undefined]);
	chat.reads[0]?.give({ ids: ["6", "5", "4"], older: 4 });
	await settle();
	expect(chat.ids()).toEqual(["6", "5", "4"]);
	expect(chat.reads.map(({ from }) => from)).toEqual([undefined, 4]);
	chat.reads[1]?.give({ ids: ["3"], older: null });
	await settle();
	expect(chat.ids()).toEqual(["6", "5", "4", "3"]);
});

test("a press that a refresh stopped is asked again", async () => {
	const chat = conversation();
	await chat.press();
	await chat.liveHint();
	expect(chat.reads.map(({ from }) => from)).toEqual([4, undefined]);
	chat.reads[1]?.give({ ids: ["6", "5", "4"], older: 4 });
	await settle();
	expect(chat.reads.map(({ from }) => from)).toEqual([4, undefined, 4]);
	chat.reads[2]?.give({ ids: ["3"], older: 3 });
	await settle();
	expect(chat.ids()).toEqual(["6", "5", "4", "3"]);
});

test("a failed press ends, and only the next press asks again", async () => {
	const chat = conversation();
	await chat.press();
	chat.reads[0]?.fail(new Error("no answer"));
	await settle();
	expect(chat.query().isFetchNextPageError).toBe(true);
	expect(chat.reads).toHaveLength(1);

	await chat.press();
	expect(chat.reads.map(({ from }) => from)).toEqual([4, 4]);
	chat.reads[1]?.give({ ids: ["3"], older: 3 });
	await settle();
	expect(chat.ids()).toEqual(["5", "4", "3"]);
});

test("a refresh that fails does not end the press", async () => {
	const chat = conversation();
	await chat.liveHint();
	await chat.press();
	chat.reads[0]?.fail(new Error("no answer"));
	await settle();
	expect(chat.reads.map(({ from }) => from)).toEqual([undefined, 4]);
});

test("after the page is in, a live hint loads no further page", async () => {
	const chat = conversation();
	await chat.press();
	chat.reads[0]?.give({ ids: ["3"], older: 3 });
	await settle();
	await chat.liveHint();
	chat.reads[1]?.give({ ids: ["5", "4"], older: 4 });
	await settle();
	chat.reads[2]?.give({ ids: ["3"], older: 3 });
	await settle();
	expect(chat.reads.map(({ from }) => from)).toEqual([4, undefined, 4]);
	expect(chat.ids()).toEqual(["5", "4", "3"]);
});

test("without an older page there is nothing to ask", () => {
	const query = {
		data: { pages: [1] },
		errorUpdateCount: 0,
		fetchStatus: "idle",
		hasNextPage: false,
		isFetchNextPageError: false,
	} as const;
	expect(olderStep(askedAt(query), query)).toBe("done");
});
