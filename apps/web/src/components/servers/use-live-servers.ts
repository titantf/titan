"use client";

import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { serverBrowserKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import type { BrowserResponse, ServerView } from "./types";

/**
 * The server list for a page that is not about servers. One read for every
 * part of the page that asks (they share the key); null until it is here.
 */
export function useLiveServers(enabled = true): BrowserResponse | null {
	const { data } = useQuery({
		enabled,
		queryFn: () => api.get<BrowserResponse>("/api/servers"),
		queryKey: serverBrowserKey(""),
		refetchInterval: livePoll(15_000),
		refetchIntervalInBackground: false,
		retry: false,
	});
	return data ?? null;
}

/**
 * Every server of `list`, or what the page came with where that is newer: a
 * list kept from the page before can be older than the page itself.
 */
export function newestServers(
	given: readonly ServerView[],
	list: readonly ServerView[]
): ServerView[] {
	const sent = new Map(given.map((server) => [server.serverId, server]));
	return list.map((server) => {
		const before = sent.get(server.serverId);
		return before && (before.updatedAt ?? "") > (server.updatedAt ?? "")
			? before
			: server;
	});
}

/**
 * The servers a page came with, as the list has them now. One that left the
 * list keeps its row, down, so its last players do not stand there as live.
 */
export function sameServersNow(
	given: readonly ServerView[],
	list: readonly ServerView[]
): ServerView[] {
	const now = new Map(
		newestServers(given, list).map((server) => [server.serverId, server])
	);
	return given.map(
		(server) =>
			now.get(server.serverId) ?? {
				...server,
				live: false,
				players: [],
				state: null,
			}
	);
}
