// A page hands its first answer to TanStack Query as `initialData`. Pure
// (bun-tested).
import type {
	InfiniteData,
	QueryClient,
	QueryKey,
} from "@tanstack/react-query";

const firstSeen = new WeakMap<object, number>();

/**
 * When this browser first got `answer`, for `initialDataUpdatedAt`.
 *
 * The router keeps a visited page and hands out the same answer again on Back,
 * however old it is. The query itself is dropped five minutes after the page
 * was left, and without this it takes that old answer for a new one and does
 * not ask the server.
 */
export function seenAt(answer: object, now: number = Date.now()): number {
	const known = firstSeen.get(answer);
	if (known !== undefined) {
		return known;
	}
	firstSeen.set(answer, now);
	return now;
}

/** The answer inside `initialData`: of an endless list, its first page. */
function answerIn(initialData: unknown): object | undefined {
	if (typeof initialData !== "object" || initialData === null) {
		return;
	}
	const { pageParams, pages } = initialData as Partial<InfiniteData<unknown>>;
	return Array.isArray(pageParams) && Array.isArray(pages)
		? answerIn(pages[0])
		: initialData;
}

interface FirstAnswer {
	initialData?: unknown;
	initialDataUpdatedAt?: unknown;
}

/**
 * Every query of `client` knows how old its first answer is (`seenAt`), also
 * where the page does not say so. A page that says it itself keeps its word.
 */
export function keepAnswerAges(client: QueryClient): void {
	const withDefaults = client.defaultQueryOptions.bind(client) as unknown as (
		options: FirstAnswer
	) => FirstAnswer;
	const withAge = (given: FirstAnswer): FirstAnswer => {
		const options = withDefaults(given);
		const answer = answerIn(options.initialData);
		return answer && options.initialDataUpdatedAt === undefined
			? { ...options, initialDataUpdatedAt: seenAt(answer) }
			: options;
	};
	client.defaultQueryOptions =
		withAge as unknown as QueryClient["defaultQueryOptions"];
}

/**
 * Shows the state that an action was answered with. A read that began before
 * the action is dropped first: its answer would put the old state back.
 */
export async function putAnswer(
	queryClient: QueryClient,
	queryKey: QueryKey,
	state: unknown
): Promise<void> {
	await queryClient.cancelQueries({ exact: true, queryKey });
	queryClient.setQueryData(queryKey, state);
}
