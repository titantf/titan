"use client";

import type {
	FavoriteServerDto,
	FavoriteServerList,
	SetFavoriteServerRequest,
	SetFavoriteServerResponse,
} from "@hype/contracts/push";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { errorMessage } from "@/components/core/use-settings";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { applyFavorite, type FavoriteSeed } from "./favorites-model";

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

/** The page's favourites, read once for every star and the filter. */
export interface ListFavorites {
	byId: ReadonlyMap<string, FavoriteServerDto>;
	ids: ReadonlySet<string>;
	retry: () => void;
	signedIn: boolean;
	/** pending: not answered yet (or signed out). */
	status: "pending" | "error" | "success";
}

/** `useFavorites` shaped for the server list (server-lobby.tsx). */
export function useListFavorites(signedIn: boolean): ListFavorites {
	const query = useFavorites(signedIn);
	const { data, refetch, status } = query;
	return useMemo(() => {
		const byId = new Map(
			(data?.items ?? []).map((f) => [f.serverId, f] as const)
		);
		return {
			byId,
			ids: new Set(byId.keys()),
			retry: () => {
				refetch();
			},
			signedIn,
			status,
		};
	}, [data, refetch, signedIn, status]);
}

const NO_SEED: FavoriteSeed = { address: "", name: "" };

/**
 * Favourite a server, or switch its "tell me when it starts filling" alert
 * (`PUT /api/servers/:id/favorite`, an explicit target state, so a retry or a
 * double click never flips it back). The cached list changes at once, so
 * every star and the Favourites filter follow; a failure puts it back. The
 * list refetches after. `seed` names a new favourite until it does.
 */
interface FavoriteUndo {
	before: FavoriteServerList | undefined;
}

export function useSetFavorite(serverId: string, seed: FavoriteSeed = NO_SEED) {
	const queryClient = useQueryClient();
	return useMutation<
		SetFavoriteServerResponse,
		Error,
		SetFavoriteServerRequest,
		FavoriteUndo
	>({
		mutationFn: (body) =>
			api.put<SetFavoriteServerResponse>(
				`/api/servers/${serverId}/favorite`,
				body
			),
		onError: (error, _body, context) => {
			if (context?.before) {
				queryClient.setQueryData(FAVORITES_QUERY_KEY, context.before);
			}
			toast.error(errorMessage(error));
		},
		onMutate: async (body) => {
			await queryClient.cancelQueries({ queryKey: FAVORITES_QUERY_KEY });
			const before =
				queryClient.getQueryData<FavoriteServerList>(FAVORITES_QUERY_KEY);
			if (before) {
				queryClient.setQueryData(
					FAVORITES_QUERY_KEY,
					applyFavorite(before, serverId, body, seed, new Date())
				);
			}
			return { before };
		},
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
