"use client";

import type {
	FavoriteServerList,
	SetFavoriteServerRequest,
	SetFavoriteServerResponse,
} from "@hype/contracts/push";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "@/components/core/use-settings";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

export const FAVORITES_QUERY_KEY = ["servers", "favorites"] as const;

/**
 * The signed-in player's favourite servers (`GET /api/servers/favorites`),
 * newest first, each with its seeding alert switch. Off when signed out.
 */
export function useFavorites(signedIn: boolean) {
	return useQuery({
		enabled: signedIn,
		queryFn: () => api.get<FavoriteServerList>("/api/servers/favorites"),
		queryKey: FAVORITES_QUERY_KEY,
		staleTime: 60_000,
	});
}

/**
 * Favourite a server, or switch its "tell me when it starts filling" alert
 * (`PUT /api/servers/:id/favorite`, an explicit target state, so a retry or a
 * double click never flips it back). The list refetches after.
 */
export function useSetFavorite(serverId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (body: SetFavoriteServerRequest) =>
			api.put<SetFavoriteServerResponse>(
				`/api/servers/${serverId}/favorite`,
				body
			),
		onError: (error) => toast.error(errorMessage(error)),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: FAVORITES_QUERY_KEY }),
	});
}

/** This server's row in the favourites list, if it is one. */
export function favoriteOf(
	list: FavoriteServerList | undefined,
	serverId: string
) {
	return list?.items.find((f) => f.serverId === serverId) ?? null;
}
