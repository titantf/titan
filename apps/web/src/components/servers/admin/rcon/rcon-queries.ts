"use client";

import type { RconCatalog, RconContext } from "@hype/contracts/staff-rcon";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { adminRconContextKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

/** Commands change with a server's plugins, so rarely while someone types. */
const CATALOG_STALE_MS = 10 * 60_000;
const PLAYERS_POLL_MS = 15_000;

const NO_CATALOG: RconCatalog = { entries: [], maps: [] };
const NO_CONTEXT: RconContext = { players: [], recent: [] };

/**
 * What the console box suggests for one server. The box works without it: an
 * answer that fails or is still on its way only means an empty list.
 */
export function useRconSuggestions(serverId: string) {
	const catalog = useQuery({
		enabled: serverId !== "",
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<RconCatalog>("/api/servers/admin/rcon/catalog", { serverId }),
		queryKey: ["servers", "admin", "rcon-catalog", serverId],
		retry: false,
		staleTime: CATALOG_STALE_MS,
	});
	const context = useQuery({
		enabled: serverId !== "",
		queryFn: () =>
			api.get<RconContext>("/api/servers/admin/rcon/context", { serverId }),
		queryKey: adminRconContextKey(serverId),
		refetchInterval: livePoll(PLAYERS_POLL_MS),
		retry: false,
	});
	return {
		catalog: catalog.data ?? NO_CATALOG,
		context: context.data ?? NO_CONTEXT,
	};
}
