import type {
	FavoriteServerDto,
	FavoriteServerList,
	SetFavoriteServerResponse,
} from "@hype/contracts/push";
import { useQueryClient } from "@tanstack/react-query";

import { keys, paths } from "@/lib/query-keys";
import type { ServerView } from "@/lib/types";

import { rollback, snapshot } from "./optimistic";
import { useApiMutation } from "./use-api-mutation";

export interface FavoriteVars {
	favorited: boolean;
	seedingAlerts?: boolean;
	/** Needed to show a new favourite before the server answers. */
	server?: Pick<ServerView, "address" | "alias" | "serverId" | "state">;
	serverId: string;
}

function placeholder(vars: FavoriteVars): FavoriteServerDto {
	const state = vars.server?.state;
	return {
		address: vars.server?.address ?? "",
		createdAt: new Date().toISOString(),
		live: state
			? {
					bots: state.bots,
					map: state.map,
					players: state.players,
					slots: state.slots,
				}
			: null,
		name:
			state?.hostname || vars.server?.alias || vars.server?.address || "Server",
		seedingAlerts: vars.seedingAlerts ?? true,
		serverId: vars.serverId,
	};
}

/**
 * Favourite / unfavourite a server and toggle its seeding alerts (PUT with the
 * explicit target state, so a retry can never flip it back). Toggles run one
 * at a time in tap order (scope), and only the last of a burst refetches, so
 * on → off → on always ends on the last state.
 */
export function useFavoriteServer() {
	const queryClient = useQueryClient();
	return useApiMutation<
		FavoriteVars,
		SetFavoriteServerResponse,
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: () => [keys.favoriteServers()],
		onError: (_error, _vars, saved) => rollback(queryClient, saved),
		onMutate: async (vars) => {
			const saved = await snapshot(queryClient, [keys.favoriteServers()]);
			queryClient.setQueryData<FavoriteServerList>(
				keys.favoriteServers(),
				(data) => {
					const items = data?.items ?? [];
					const nextCursor = data?.nextCursor ?? null;
					if (!vars.favorited) {
						return {
							items: items.filter((f) => f.serverId !== vars.serverId),
							nextCursor,
						};
					}
					const existing = items.find((f) => f.serverId === vars.serverId);
					if (existing) {
						return {
							items: items.map((f) =>
								f.serverId === vars.serverId
									? {
											...f,
											seedingAlerts: vars.seedingAlerts ?? f.seedingAlerts,
										}
									: f
							),
							nextCursor,
						};
					}
					return { items: [placeholder(vars), ...items], nextCursor };
				}
			);
			return saved;
		},
		request: ({ favorited, seedingAlerts, serverId }) => ({
			body: { favorited, seedingAlerts },
			method: "PUT",
			path: paths.favoriteServer(serverId),
		}),
		scope: "favorite-server",
	});
}
