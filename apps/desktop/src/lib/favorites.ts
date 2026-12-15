// Favourite servers for any page (Servers, Home, right-click menus): the
// saved list, whether a server is starred, and a toggle. Signed in, Rust
// keeps the list on the titan.tf account (favorite_sync.rs). Matching and the
// connect target live in servers.ts.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import { keys, useCommand, useEvent, useSettings } from "./queries";
import { favoriteArgs, isFavoriteIn } from "./servers";
import type { FavoriteServer, Server, Settings } from "./types";

const NONE: FavoriteServer[] = [];

function useStoreFavorites() {
	const client = useQueryClient();
	return useCallback(
		(next: FavoriteServer[]) =>
			client.setQueryData<Settings>(keys.settings, (prev) =>
				prev ? { ...prev, favorites: next } : prev
			),
		[client]
	);
}

/**
 * Mount once at the app root: Rust sends the list whenever it changes (a
 * star pressed here or on titan.tf, a repaired address), whatever page is open.
 */
export function useFavoritesListener() {
	useEvent("favorites://changed", useStoreFavorites());
}

export function useFavorites() {
	const settings = useSettings();
	const { isPending, mutate } = useCommand("toggle_favorite");
	const store = useStoreFavorites();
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
