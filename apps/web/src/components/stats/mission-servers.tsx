import type { ServerRotations } from "@hype/contracts/server-rotation";

import {
	mvmServers,
	serversOnMap,
	serversRotating,
} from "@/components/map-db/detail/view-model";
import { ServerTableLazy } from "@/components/servers/server-table-lazy";
import type { BrowserResponse } from "@/components/servers/types";
import { apiGet } from "@/lib/api";
import { optionalRead } from "@/lib/optional-read";

import { MissionHeading } from "./mission-heading";

/**
 * Where a mission can be played: the MvM servers on its map now, then those
 * with the map in their rotation. Nothing when no server has it.
 */
export async function MissionServers({ map }: { map: string }) {
	const [browser, rotations] = await Promise.all([
		optionalRead(apiGet<BrowserResponse>("/api/servers")),
		optionalRead(apiGet<ServerRotations>("/api/servers/rotations")),
	]);
	const all = mvmServers(browser?.servers ?? [], map);
	const servers = [
		...new Set([
			...serversOnMap(all, map),
			...serversRotating(all, rotations?.servers ?? [], map),
		]),
	];
	if (servers.length === 0) {
		return null;
	}
	return (
		<section aria-labelledby="mission-servers">
			<MissionHeading id="mission-servers">Play it on</MissionHeading>
			<ServerTableLazy servers={servers} />
		</section>
	);
}
