"use client";

import { OpenSection } from "@/components/core/open-section";
import { ServerTableLazy } from "@/components/servers/server-table-lazy";
import type { ServerView } from "@/components/servers/types";
import { countLabel } from "@/lib/format";

import { Panel, PanelEmpty } from "./panel";
import { useMapServers } from "./use-map-servers";

interface MapServersProps {
	/** The map's file name. */
	map: string;
	/** The servers on it when the page was made; null: the list was silent. */
	servers: ServerView[] | null;
}

function PlayingNow({ map, servers: given }: MapServersProps) {
	const servers = useMapServers(given, map);
	const live = servers?.filter((s) => s.state).length ?? 0;
	let empty: string | null = null;
	if (servers === null) {
		empty =
			"We cannot tell which servers run this map right now. Try again in a moment.";
	} else if (servers.length === 0) {
		empty = "No server is running this map right now.";
	}
	return (
		<Panel
			aside={live > 0 ? countLabel(live, "server") : null}
			flush
			id="map-servers"
			title="Playing this map now"
		>
			{servers && empty === null ? (
				<ServerTableLazy servers={servers} />
			) : (
				<PanelEmpty className="mx-4 sm:mx-5">{empty}</PanelEmpty>
			)}
		</Panel>
	);
}

/**
 * The servers running this map right now (the server list's own rows). No
 * panel at all while no game server is registered: the rows would link to the
 * held-off server list.
 */
export function MapServers({ map, servers }: MapServersProps) {
	return (
		<OpenSection href="/servers">
			<PlayingNow map={map} servers={servers} />
		</OpenSection>
	);
}

/**
 * The servers with this map in their rotation (titantf/titan#425): the
 * pools staff gave them. No panel while none has it, or the lists failed.
 */
export function MapRotation({ servers }: { servers: ServerView[] | null }) {
	if (!servers || servers.length === 0) {
		return null;
	}
	return (
		<OpenSection href="/servers">
			<Panel
				aside={countLabel(servers.length, "server")}
				flush
				id="map-rotation"
				title="In rotation on"
			>
				<ServerTableLazy servers={servers} />
			</Panel>
		</OpenSection>
	);
}
