"use client";

import { cn } from "@hype/ui/lib/utils";

import { useMe } from "@/hooks/use-me";

import { FavoriteStar, SeedingAlertSwitch } from "./favorite-toggle";
import type { ServerView } from "./types";
import { favoriteOf, useFavorites } from "./use-favorites";
import { serverName } from "./utils";

/** The star of a server's own page, the same as on its row in the list. */
export function ServerStar({ server }: { server: ServerView }) {
	const { data: viewer } = useMe();
	const signedIn = Boolean(viewer?.profile);
	const { data } = useFavorites(signedIn);
	return (
		<FavoriteStar
			on={favoriteOf(data, server.serverId) !== null}
			seed={{ address: server.address, name: serverName(server) }}
			serverId={server.serverId}
			signedIn={signedIn}
		/>
	);
}

/**
 * This server's "Tell me when it starts filling". The alert opens this page,
 * so it can be turned off here. It keeps its place until the account answers.
 */
export function ServerAlert({ serverId }: { serverId: string }) {
	const { data: viewer } = useMe();
	const { data, isError } = useFavorites(Boolean(viewer?.profile));
	if (!viewer?.profile || (isError && !data)) {
		return null;
	}
	return (
		<div className={cn("rounded-xl bg-card p-4", !data && "invisible")}>
			<SeedingAlertSwitch
				favorite={favoriteOf(data, serverId)}
				serverId={serverId}
			/>
		</div>
	);
}
