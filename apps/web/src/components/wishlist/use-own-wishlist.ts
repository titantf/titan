"use client";

// Reading and changing your own wishlist page (#4987). Every change shows at
// once; an answer that says no puts the server's list back.
import type { PlayerSettingsPatch } from "@hype/contracts/player-settings";
import type {
	OwnWishlist,
	Wish,
	WishIds,
	WishlistAudience,
} from "@hype/contracts/wishlist";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { toastError } from "@/components/commerce/use-api-error";
import { useSavePlayerSettings } from "@/components/core/use-player-settings";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { useRefreshWishlist, WISHLIST_KEY } from "./use-wishlist";
import { inOrder, putBack, sendLast } from "./wish-list";

const URL = "/api/commerce/wishlist";
const OWN_KEY = [...WISHLIST_KEY, "own"] as const;
/** One after another: the last order the player made is the one that stays. */
const CHANGE_KEY = ["wishlist-change"] as const;
const ORDER_KEY = [...CHANGE_KEY, "order"] as const;
/** Time enough to read the message and take a mistake back. */
const UNDO_MS = 10_000;

export const useOwnWishlist = () =>
	useQuery({
		queryFn: () => api.get<OwnWishlist>(URL),
		queryKey: OWN_KEY,
	});

const itemUrl = (id: string) => `${URL}/items/${id}`;
const saveOrder = (itemIds: string[]) =>
	api.put<WishIds>(`${URL}/order`, { itemIds });

/** Shows a change on the page before the server has it. */
function useShow() {
	const queryClient = useQueryClient();
	return async (change: (list: OwnWishlist) => OwnWishlist) => {
		await queryClient.cancelQueries({ queryKey: OWN_KEY });
		queryClient.setQueryData<OwnWishlist>(OWN_KEY, (list) =>
			list ? change(list) : list
		);
	};
}

/**
 * Reads the list again, unless a later change is still on its way. Nothing
 * waits for it: the note's window closes at the answer.
 */
function useSettled() {
	const queryClient = useQueryClient();
	const refresh = useRefreshWishlist();
	return () => {
		if (queryClient.isMutating({ mutationKey: CHANGE_KEY }) <= 1) {
			refresh();
		}
	};
}

const CHANGE = {
	meta: { refreshed: true },
	mutationKey: CHANGE_KEY,
	onError: (error: unknown) => toastError(error),
	scope: { id: "wishlist-change" },
};

/** Puts the list in the order of these item ids. */
export function useOrderWishes() {
	const queryClient = useQueryClient();
	const show = useShow();
	const onSettled = useSettled();
	return useMutation({
		...CHANGE,
		mutationFn: (ids: string[]) =>
			sendLast(
				() => saveOrder(ids),
				() => queryClient.isMutating({ mutationKey: ORDER_KEY }) > 1
			),
		mutationKey: ORDER_KEY,
		onMutate: (ids: string[]) =>
			show((list) => ({ ...list, items: inOrder(list.items, ids) })),
		onSettled,
	});
}

/** Writes the note of one wish; an empty one takes it off. */
export function useWishNote() {
	const show = useShow();
	const onSettled = useSettled();
	return useMutation({
		...CHANGE,
		mutationFn: ({ itemId, note }: { itemId: string; note: string }) =>
			api.patch(itemUrl(itemId), { note }),
		onMutate: ({ itemId, note }) =>
			show((list) => ({
				...list,
				items: list.items.map((wish) =>
					wish.item.id === itemId ? { ...wish, note } : wish
				),
			})),
		onSettled,
	});
}

interface Removed {
	/** The list before it was taken off; for Undo, the list with it back. */
	ids: string[];
	wish: Wish;
}

/** Takes an item off the list, with a message to put it back where it was. */
export function useRemoveWish() {
	const queryClient = useQueryClient();
	const show = useShow();
	const onSettled = useSettled();
	const undo = useMutation({
		...CHANGE,
		mutationFn: async ({ ids, wish }: Removed) => {
			await api.put(itemUrl(wish.item.id));
			if (wish.note) {
				await api.patch(itemUrl(wish.item.id), { note: wish.note });
			}
			return saveOrder(ids);
		},
		onMutate: ({ ids, wish }) =>
			show((list) => ({
				...list,
				items: inOrder(
					[...list.items.filter(({ item }) => item.id !== wish.item.id), wish],
					ids
				),
			})),
		onSettled,
	});
	return useMutation({
		...CHANGE,
		mutationFn: ({ wish }: Removed) => api.delete(itemUrl(wish.item.id)),
		onMutate: ({ wish }) =>
			show((list) => ({
				...list,
				items: list.items.filter(({ item }) => item.id !== wish.item.id),
			})),
		onSettled,
		onSuccess: (_answer, { ids, wish }) => {
			const putItBack = () => {
				const list = queryClient.getQueryData<OwnWishlist>(OWN_KEY);
				const now = list?.items.map(({ item }) => item.id) ?? ids;
				undo.mutate({ ids: putBack(now, wish.item.id, ids), wish });
			};
			toast(`${wish.item.name} is off your wishlist`, {
				action: { label: "Undo", onClick: putItBack },
				duration: UNDO_MS,
			});
		},
	});
}

/** Saves who may see the list; the question about old favourites is answered. */
export function useSaveAudience() {
	const show = useShow();
	const refresh = useRefreshWishlist();
	const { mutateAsync } = useSavePlayerSettings();
	return async (audience: WishlistAudience) => {
		const patch: PlayerSettingsPatch = { wishlist: audience };
		await show((list) => ({ ...list, ask: false, audience }));
		// The setting says itself what went wrong; the list is read again.
		await mutateAsync(patch).catch(() => undefined);
		await refresh();
	};
}
