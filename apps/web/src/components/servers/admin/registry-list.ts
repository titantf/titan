import type { StaffServerPlace } from "@hype/contracts/staff-server-place";
import type { RegistrySponsor } from "@hype/contracts/staff-sponsored-servers";

import {
	byNewest,
	type ListFilter,
	type ListSort,
} from "@/components/admin/kit/list-tools-rows";

import { PLACE_SORTS, placeText } from "./server-list-tools";

/** A row of GET /api/servers/admin/registry. */
export interface RegistryServer {
	address: string;
	alias: string;
	countryId: string;
	enabled: boolean;
	featured: boolean;
	flagId: string;
	hasToken: boolean;
	host: string;
	id: string;
	label: string;
	lastHeartbeatAt?: string | null;
	locked: boolean;
	nodeId: string;
	pingUrl: string;
	/** Name, country and listed region, as every staff list shows them. */
	place: StaffServerPlace;
	/** Staff alert above this many players; null = the config's number. */
	playerAlertAbove: number | null;
	region: string;
	/** The active sponsor (owner, plan, paid until), or null. */
	sponsor: RegistrySponsor | null;
	tags: string[];
	/** Sent back with an edit, so it never overwrites a newer one (#3977). */
	updatedAt: string | null;
}

export const REGISTRY_FILTERS: readonly ListFilter<RegistryServer>[] = [
	{ label: "Shown", match: (s) => s.enabled, value: "shown" },
	{ label: "Hidden", match: (s) => !s.enabled, value: "hidden" },
	{ label: "Sponsored", match: (s) => s.sponsor !== null, value: "sponsored" },
	{ label: "No token", match: (s) => !s.hasToken, value: "no-token" },
];

export const REGISTRY_SORTS: readonly ListSort<RegistryServer>[] = [
	{ label: "Registry order", value: "registry" },
	...PLACE_SORTS.slice(1).map(({ compare, label, value }) => ({
		compare: (a: RegistryServer, b: RegistryServer) =>
			compare?.(a.place, b.place) ?? 0,
		label,
		value,
	})),
	{
		compare: (a, b) => byNewest(a.lastHeartbeatAt, b.lastHeartbeatAt),
		label: "Last heartbeat",
		value: "heartbeat",
	},
];

/** What the search of the registry reads. */
export const registryText = (s: RegistryServer) =>
	placeText(s.place, `#${s.label}`, s.alias, s.host, s.region, ...s.tags);
