"use client";

/**
 * The viewer's birthday friends (`GET /api/birthday-gifts/friends`), on its
 * own so the places that only link to the send page (profile banner, home
 * band, follows list) do not load the gift lists and mutations of
 * use-birthday-gifts.ts. The live topic `birthday-gifts` refreshes it
 * (BIRTHDAY_FRIENDS_KEY is under BIRTHDAY_GIFTS_KEY).
 */
import type { BirthdayFriendList } from "@hype/contracts/birthday-gifts";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { BIRTHDAY_FRIENDS_KEY } from "@/lib/live/query-keys";

/** Base path of the birthday gift routes. */
export const BIRTHDAY_GIFTS_API = "/api/birthday-gifts";

/**
 * The viewer's settled friends whose birthday window is open. Pass
 * `enabled: false` while signed out (the route needs a session).
 */
export function useBirthdayFriends({
	enabled = true,
	initialData,
}: {
	enabled?: boolean;
	initialData?: BirthdayFriendList;
} = {}) {
	return useQuery({
		enabled,
		initialData,
		queryFn: () => api.get<BirthdayFriendList>(`${BIRTHDAY_GIFTS_API}/friends`),
		queryKey: BIRTHDAY_FRIENDS_KEY,
		staleTime: 60_000,
	});
}
