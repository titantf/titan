import { pingTarget } from "@hype/contracts/servers-limits";

import { regionPingPoint } from "@/lib/ping/regions";

/**
 * What the browser times for a server: its own ping point when an admin set
 * one, else its region's (#942). Null only for a region with no ping point.
 */
export function pingPointOf(server: {
	pingUrl: string;
	region: string;
}): { regionPlace?: string; target: string } | null {
	const own = pingTarget(server.pingUrl);
	if (own) {
		return { target: own };
	}
	const region = regionPingPoint(server.region);
	return region ? { regionPlace: region.place, target: region.target } : null;
}
