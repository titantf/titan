// Favourite servers for any page (Servers, Home, right-click menus): the
// saved list, whether a server is starred, and a toggle. Matching and the
// connect target live in servers.ts.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import { keys, useCommand, useEvent, useSettings } from "./queries";
import { favoriteArgs, isFavoriteIn } from "./servers";
import type { FavoriteServer, Server, Settings } from "./types";

const NONE: FavoriteServer[] = [];

export function useFavorites() {
	const settings = useSettings();
	const client = useQueryClient();
	const { isPending, mutate } = useCommand("toggle_favorite");

	const store = useCallback(
		(next: FavoriteServer[]) =>
			client.setQueryData<Settings>(keys.settings, (prev) =>
				prev ? { ...prev, favorites: next } : prev
			),
		[client]
	);
	// Rust repairs saved favourites from the server list and sends the result.
	useEvent("favorites://changed", store);

	const favorites = settings.data?.favorites ?? NONE;
	const isFavorite = useCallback(
		(server: Server) => isFavoriteIn(favorites, server),
		[favorites]
	);
	const toggle = useCallback(
		(server: Server) => mutate(favoriteArgs(server), { onSuccess: store }),
		[mutate, store]
	);
	return useMemo(
		() => ({ favorites, isFavorite, pending: isPending, toggle }),
		[favorites, isFavorite, isPending, toggle]
	);
}
