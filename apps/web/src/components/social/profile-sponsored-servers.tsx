"use client";

import { OpenSection } from "@/components/core/open-section";
import { Panel } from "@/components/map-db/detail/panel";
import { ServerTableLazy } from "@/components/servers/server-table-lazy";
import type { ServerView } from "@/components/servers/types";
import { countLabel } from "@/lib/format";

/**
 * "Sponsored servers" on a sponsor's profile (#1169): the servers they pay
 * for now, as rows of the server list (region, name, mode, players, Join).
 * Hidden while the server list is switched off, as the map page's lists.
 */
export function ProfileSponsoredServers({
	servers,
}: {
	servers: ServerView[];
}) {
	const live = servers.filter((s) => s.state).length;
	return (
		<OpenSection href="/servers">
			<Panel
				aside={live > 0 ? `${countLabel(live, "server")} online` : null}
				flush
				id="sponsored-servers"
				title="Sponsored servers"
			>
				<ServerTableLazy servers={servers} />
			</Panel>
		</OpenSection>
	);
}
