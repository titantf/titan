import { describe, expect, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { keepAnswerAges, putAnswer, seenAt } from "./page-answer";

const KEY = ["page-answer"];
const STALE_MS = 15_000;

test("the same answer keeps the time it came in", () => {
	const answer = { ore: 0 };
	expect(seenAt(answer, 1000)).toBe(1000);
	expect(seenAt(answer, 400_000)).toBe(1000);
	expect(seenAt({ ore: 0 }, 400_000)).toBe(400_000);
});

test("an old answer that Back brings again is read anew", async () => {
	const answer = { ore: 0 };
	seenAt(answer, Date.now() - 400_000);
	const client = new QueryClient();
	const observer = new QueryObserver(client, {
		initialData: answer,
		initialDataUpdatedAt: seenAt(answer),
		queryFn: () => Promise.resolve({ ore: 900 }),
		queryKey: KEY,
		staleTime: STALE_MS,
	});
	const read = new Promise<void>((resolve) => {
		observer.subscribe(({ data }) => {
			if (data?.ore === 900) {
				resolve();
			}
		});
	});
	await read;
	expect(client.getQueryData<typeof answer>(KEY)).toEqual({ ore: 900 });
	client.clear();
});

describe("a client that keeps the age of every first answer", () => {
	const OLD = Date.now() - 400_000;

	/** When a query that starts with `options` says its answer came. */
	function ageOf(options: {
		initialData?: unknown;
		initialDataUpdatedAt?: number;
	}) {
		const client = new QueryClient();
		keepAnswerAges(client);
		const observer = new QueryObserver(client, { ...options, queryKey: KEY });
		const { dataUpdatedAt } = observer.getCurrentResult();
		client.clear();
		return dataUpdatedAt;
	}

	test("knows an old answer of a page that does not say so", () => {
		const answer = { deals: [] };
		seenAt(answer, OLD);
		expect(ageOf({ initialData: answer })).toBe(OLD);
	});

	test("knows the first page of an endless list", () => {
		const first = { items: [] };
		seenAt(first, OLD);
		const initialData = { pageParams: [null], pages: [first] };
		expect(ageOf({ initialData })).toBe(OLD);
	});

	test("takes a new answer for new, and the page's own word", () => {
		const before = Date.now();
		expect(ageOf({ initialData: { deals: [] } })).toBeGreaterThanOrEqual(
			before
		);
		const own = { initialData: { deals: [] }, initialDataUpdatedAt: 5 };
		expect(ageOf(own)).toBe(5);
	});

	test("leaves a query without a first answer alone", () => {
		expect(ageOf({})).toBe(0);
		expect(ageOf({ initialData: null })).toBeGreaterThan(OLD);
	});
});

test("a read from before an action does not put the old state back", async () => {
	const client = new QueryClient();
	client.setQueryData(KEY, "before");
	const slow = Promise.withResolvers<string>();
	const read = client
		.fetchQuery({ queryFn: () => slow.promise, queryKey: KEY })
		.catch(() => undefined);
	await putAnswer(client, KEY, "after");
	slow.resolve("before");
	await read;
	await slow.promise;
	expect(client.getQueryData<string>(KEY)).toBe("after");
	client.clear();
});
