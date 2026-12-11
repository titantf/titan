import { OpenSection } from "@/components/core/open-section";
import { ServerTable } from "@/components/servers/server-browser";
import type { ServerView } from "@/components/servers/types";
import { countLabel } from "@/lib/format";

import { Panel, PanelEmpty } from "./panel";

/**
 * The servers running this map right now (the server browser's own table);
 * null when the server list did not answer. No panel at all while no game
 * server is registered: the rows would link to the held-off server list.
 */
export function MapServers({ servers }: { servers: ServerView[] | null }) {
	const live = servers?.filter((s) => s.state).length ?? 0;
	let empty: string | null = null;
	if (servers === null) {
		empty = "The server list did not answer. Try again in a moment.";
	} else if (servers.length === 0) {
		empty = "No server is running this map right now.";
	}
	return (
		<OpenSection href="/servers">
			<Panel
				aside={live > 0 ? countLabel(live, "server") : null}
				flush
				id="map-servers"
				title="Playing this map now"
			>
				{servers && empty === null ? (
					<ServerTable servers={servers} />
				) : (
					<PanelEmpty className="mx-4 sm:mx-5">{empty}</PanelEmpty>
				)}
			</Panel>
		</OpenSection>
	);
}
