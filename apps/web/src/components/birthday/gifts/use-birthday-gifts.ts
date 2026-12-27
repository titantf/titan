"use client";

/**
 * Data of birthday gifts (`/api/birthday-gifts/*`). The query keys live in
 * `lib/live/query-keys.ts`, so the live topic `birthday-gifts` (sent,
 * opened, returned) refreshes these lists on both sides; they are
 * re-exported here for the components.
 */
import {
	BIRTHDAY_GIFTABLE_MAX,
	type BirthdayGift,
	type BirthdayGiftableItem,
	type BirthdayGiftablePage,
	type BirthdayGiftInput,
	type BirthdayGiftList,
	type BirthdayGiftResult,
} from "@hype/contracts/birthday-gifts";
import {
	type InfiniteData,
	type QueryClient,
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { useAttemptKey, useAttemptKeys } from "@/lib/attempt-keys";
import {
	BIRTHDAY_GIFTABLE_KEY,
	BIRTHDAY_GIFTS_KEY,
	BIRTHDAY_RECEIVED_KEY,
	BIRTHDAY_SENT_KEY,
} from "@/lib/live/query-keys";
import { ECONOMY_QUERY_KEYS } from "@/lib/query-policy";

import { BIRTHDAY_GIFTS_API as BASE } from "./use-birthday-friends";

export {
	BIRTHDAY_GIFTABLE_KEY,
	BIRTHDAY_GIFTS_KEY,
	BIRTHDAY_RECEIVED_KEY,
	BIRTHDAY_SENT_KEY,
	birthdayGiftableKey,
} from "@/lib/live/query-keys";

/** Reads at most (5,000 copies, the trade inventory's own limit). */
const GIFTABLE_MAX_READS = 5;
/** Reads in flight at once. */
const GIFTABLE_PARALLEL = 2;

const readGiftable = (page: number) =>
	api.get<BirthdayGiftablePage>(`${BASE}/giftable`, {
		limit: BIRTHDAY_GIFTABLE_MAX,
		page,
	});

/** Pages `from` to `last`, GIFTABLE_PARALLEL at a time. */
async function readPages(
	from: number,
	last: number
): Promise<BirthdayGiftablePage[]> {
	if (from > last) {
		return [];
	}
	const batch = await Promise.all(
		Array.from(
			{ length: Math.min(GIFTABLE_PARALLEL, last - from + 1) },
			(_, n) => readGiftable(from + n)
		)
	);
	return [...batch, ...(await readPages(from + GIFTABLE_PARALLEL, last))];
}

/**
 * Every copy of the viewer's inventory, newest first, each with why it
 * cannot be given (null when it can): the item picker searches, filters
 * and sorts the whole list.
 */
export function useGiftableItems() {
	return useQuery({
		queryFn: async (): Promise<BirthdayGiftableItem[]> => {
			const first = await readGiftable(1);
			const rest = await readPages(
				2,
				Math.min(first.pages, GIFTABLE_MAX_READS)
			);
			// A copy that moved between two reads is listed once.
			const byId = new Map(
				[first, ...rest].flatMap((p) => p.items).map((item) => [item.id, item])
			);
			return [...byId.values()];
		},
		queryKey: [...BIRTHDAY_GIFTABLE_KEY, "all"],
	});
}

function useGiftList(
	side: "received" | "sent",
	initialData?: BirthdayGiftList
) {
	return useInfiniteQuery({
		getNextPageParam: (last: BirthdayGiftList) => last.nextCursor ?? undefined,
		initialData: initialData
			? { pageParams: [undefined], pages: [initialData] }
			: undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<BirthdayGiftList>(`${BASE}/${side}`, { cursor: pageParam }),
		queryKey: side === "received" ? BIRTHDAY_RECEIVED_KEY : BIRTHDAY_SENT_KEY,
	});
}

/** Presents the viewer received, newest first (wrapped ones hide their contents). */
export function useReceivedGifts(initialData?: BirthdayGiftList) {
	return useGiftList("received", initialData);
}

/** Gifts the viewer sent, newest first. */
export function useSentGifts(initialData?: BirthdayGiftList) {
	return useGiftList("sent", initialData);
}

/** Every gift loaded in an infinite list, in order. */
export const giftsOf = (
	data: InfiniteData<BirthdayGiftList> | undefined
): BirthdayGift[] => data?.pages.flatMap((page) => page.items) ?? [];

/** Put the server's copy of one gift into a loaded list. */
function replaceGift(client: QueryClient, gift: BirthdayGift) {
	for (const key of [BIRTHDAY_RECEIVED_KEY, BIRTHDAY_SENT_KEY]) {
		client.setQueryData<InfiniteData<BirthdayGiftList>>(key, (data) =>
			data
				? {
						...data,
						pages: data.pages.map((page) => ({
							...page,
							items: page.items.map((g) => (g.id === gift.id ? gift : g)),
						})),
					}
				: data
		);
	}
}

/** After a gift moved items: every gift list and the inventory. */
function refreshAfterMove(client: QueryClient) {
	client.invalidateQueries({ queryKey: BIRTHDAY_GIFTS_KEY });
	for (const queryKey of ECONOMY_QUERY_KEYS) {
		client.invalidateQueries({ queryKey });
	}
}

/**
 * Send a gift. One Idempotency-Key per attempt: retrying the same gift after
 * a network error reuses it, so the server answers with the gift it already
 * wrapped instead of ALREADY_SENT. The caller shows errors inline.
 */
export function useSendGift() {
	const client = useQueryClient();
	const attempt = useAttemptKey();
	return useMutation({
		meta: { refreshed: true, silent: true },
		mutationFn: (input: BirthdayGiftInput) =>
			api.post<BirthdayGiftResult>(BASE, input, {
				idempotencyKey: attempt.keyFor(input),
			}),
		onError: (error) => {
			attempt.settle(error);
			refreshAfterMove(client);
		},
		onSuccess: () => {
			attempt.reset();
			refreshAfterMove(client);
		},
	});
}

/**
 * Unwrap a received present. Returns the opened gift (a second open answers
 * the same opened gift). The caller shows errors inline.
 */
export function useOpenGift() {
	const client = useQueryClient();
	const attempts = useAttemptKeys();
	return useMutation({
		meta: { refreshed: true, silent: true },
		mutationFn: (id: string) =>
			api.post<BirthdayGiftResult>(
				`${BASE}/${encodeURIComponent(id)}/open`,
				undefined,
				{ idempotencyKey: attempts.keyFor(`open:${id}`) }
			),
		onError: (error, id) => {
			attempts.settle(`open:${id}`, error);
		},
		onSuccess: ({ gift }) => {
			attempts.done(`open:${gift.id}`);
			replaceGift(client, gift);
			refreshAfterMove(client);
		},
	});
}
