"use client";

import { useMemo } from "react";

import type { ServerView } from "@/components/servers/types";
import {
	newestServers,
	useLiveServers,
} from "@/components/servers/use-live-servers";

import { serversOnMap } from "./view-model";

/**
 * The servers on this map now. `given` came with the page (null: the server
 * list did not answer); from then on they follow the list: one that went to
 * another map leaves, one that came to this map joins. A page that came with
 * none asks nothing. While the status check is stopped nobody knows who left,
 * so the ones the page came with stay.
 */
export function useMapServers(
	given: ServerView[] | null,
	map: string
): ServerView[] | null {
	const list = useLiveServers(Boolean(given?.length));
	return useMemo(
		() =>
			given && list && list.statusKnown !== false
				? serversOnMap(newestServers(given, list.servers), map)
				: given,
		[given, list, map]
	);
}
