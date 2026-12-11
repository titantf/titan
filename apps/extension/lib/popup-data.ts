import type { ClientVersionsResponse } from "@hype/contracts/client";
import { isClientOutdated } from "@hype/contracts/client";

import type { ApiClient } from "./request";
import type { Me, PlayerCount, ServerView } from "./types";

export const MAX_SERVERS = 8;

export interface PopupData {
	count: PlayerCount | null;
	/** Set when nothing could be loaded (site unreachable). */
	error: string | null;
	me: Me | null;
	/** `/api/core/viewer` failed (signed out is `me: null`, not an error). */
	meError: string | null;
	servers: ServerView[];
	/** This build is below the server's supported minimum. */
	updateRequired: boolean;
}

/** Busiest live servers first. */
export const topServers = (servers: ServerView[], max = MAX_SERVERS) =>
	servers
		.filter((s) => s.live && s.state)
		.sort((a, b) => (b.state?.players ?? 0) - (a.state?.players ?? 0))
		.slice(0, max);

function reason(result: PromiseSettledResult<unknown>): string | null {
	if (result.status === "fulfilled") {
		return null;
	}
	return result.reason instanceof Error
		? result.reason.message
		: String(result.reason);
}

/** Everything the popup shows, loaded in parallel; partial failures degrade. */
export async function loadPopupData(
	api: ApiClient,
	version: string
): Promise<PopupData> {
	const [count, list, me, versions] = await Promise.allSettled([
		api.get<PlayerCount>("/api/servers/playercount"),
		api.get<{ servers: ServerView[] }>("/api/servers"),
		// `/viewer` answers null (200) when signed out; `/me` would log a 401.
		api.get<Me | null>("/api/core/viewer"),
		api.get<ClientVersionsResponse>("/api/client-versions"),
	]);
	const failed = [count, list].every((r) => r.status === "rejected");
	return {
		count: count.status === "fulfilled" ? count.value : null,
		error: failed ? "titan.tf is unreachable." : null,
		me: me.status === "fulfilled" ? me.value : null,
		meError: reason(me),
		servers: list.status === "fulfilled" ? topServers(list.value.servers) : [],
		updateRequired:
			versions.status === "fulfilled" &&
			isClientOutdated("extension", version, versions.value.minimum),
	};
}
