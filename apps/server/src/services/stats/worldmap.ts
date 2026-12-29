// World map (worldmap.php / load_worldmap.php): registered players per country
// (all time) and players active in the last 24 h, plus game-server markers.
import type { WorldMapData } from "@hype/contracts/stats";
import { GameServerModel, ProfileModel } from "@hype/db";

import { countryCode } from "./countries";
import { WINDOWS } from "./formulas";

type WorldMapSeries = WorldMapData["allTime"];
type WorldMapMarker = WorldMapData["markers"][number];

/**
 * Fixed marker positions keyed by the registry's `countryId`: the same codes
 * as the ping map (packages/site/src/components/servers/locations.ts). The
 * servers of a code that is missing here have no pin.
 */
const MARKERS: Record<string, { latLng: [number, number]; name: string }> = {
	AE: { latLng: [25.2, 55.27], name: "United Arab Emirates" },
	AU: { latLng: [-25.2744, 133.7751], name: "Australia" },
	BR: { latLng: [-14.235, -51.9253], name: "Brazil" },
	CA: { latLng: [56.1304, -106.3468], name: "Canada" },
	DE: { latLng: [49.4521, 11.0767], name: "Germany" },
	FI: { latLng: [60.1699, 24.9384], name: "Finland" },
	FR: { latLng: [50.9871, 2.1255], name: "France" },
	HK: { latLng: [22.32, 114.17], name: "Hong Kong" },
	IL: { latLng: [41.88, -87.63], name: "Chicago" },
	IN: { latLng: [19.08, 72.88], name: "India" },
	JP: { latLng: [35.68, 139.69], name: "Japan" },
	KR: { latLng: [37.57, 126.98], name: "South Korea" },
	LA: { latLng: [34.05, -118.24], name: "Los Angeles" },
	MY: { latLng: [3.14, 101.69], name: "Malaysia" },
	NL: { latLng: [52.37, 4.9], name: "Netherlands" },
	NY: { latLng: [40.7128, -74.006], name: "New York" },
	PL: { latLng: [52.23, 21.01], name: "Poland" },
	RU: { latLng: [61.524, 105.3188], name: "Russia" },
	SE: { latLng: [59.33, 18.07], name: "Sweden" },
	SG: { latLng: [1.3521, 103.8198], name: "Singapore" },
	TX: { latLng: [32.78, -96.8], name: "Dallas" },
	UK: { latLng: [55.3781, -3.436], name: "United Kingdom" },
	US: { latLng: [37.4316, -78.6569], name: "United States" },
	VA: { latLng: [37.4316, -78.6569], name: "Virginia" },
	WA: { latLng: [47.61, -122.33], name: "Seattle" },
	ZA: { latLng: [-26.2, 28.05], name: "South Africa" },
};
const MARKER_ALIASES: Record<string, string> = { GB: "UK" };

/** Region server counts hard-coded in legacy inc/servers.php (used when no heartbeat data exists). */
const LEGACY_SERVER_COUNTS: Record<string, number> = {
	BR: 0,
	DE: 6,
	FR: 4,
	NY: 3,
	SG: 14,
	UK: 0,
};

/** The index that holds every profile's country (@hype/db profile-indexes.ts). */
const COUNTRY_INDEX = { country: 1, score: -1, _id: 1 } as const;

/** Players per country: those of `match`, or all of them from the index alone. */
async function countryCounts(
	match?: Record<string, unknown>
): Promise<WorldMapSeries> {
	const counting = ProfileModel.aggregate<{ _id: string; n: number }>([
		{ $match: match ?? {} },
		{ $group: { _id: "$country", n: { $sum: 1 } } },
	]);
	const groups = await (match ? counting : counting.hint(COUNTRY_INDEX));
	const countries: Record<string, number> = {};
	let total = 0;
	for (const g of groups) {
		total += g.n;
		const code = countryCode(g._id);
		if (code) {
			countries[code] = (countries[code] ?? 0) + g.n;
		}
	}
	return { countries, total };
}

/** Marker per registry country (enabled game servers); null when none are registered. */
async function registryMarkers(): Promise<WorldMapMarker[] | null> {
	const rows = await GameServerModel.aggregate<{ _id: unknown; n: number }>([
		{ $match: { enabled: { $ne: false } } },
		{ $group: { _id: "$countryId", n: { $sum: 1 } } },
	]);
	if (rows.length === 0) {
		return null;
	}
	const markers: WorldMapMarker[] = [];
	for (const r of rows) {
		const raw = String(r._id ?? "").toUpperCase();
		const id = MARKER_ALIASES[raw] ?? raw;
		const marker = MARKERS[id];
		if (marker) {
			markers.push({ id, ...marker, servers: r.n });
		}
	}
	return markers;
}

/** World map data. 24 h = website or game activity within the last 86 400 s. */
export async function worldMap(): Promise<WorldMapData> {
	const since = new Date(Date.now() - WINDOWS["24h"] * 1000);
	const [allTime, last24h, live] = await Promise.all([
		countryCounts(),
		countryCounts({
			$or: [
				{ lastSeenWebAt: { $gt: since } },
				{ lastPlayedAt: { $gt: since } },
			],
		}),
		registryMarkers(),
	]);
	const markers =
		live ??
		Object.entries(LEGACY_SERVER_COUNTS).map(([id, servers]) => ({
			id,
			...(MARKERS[id] as { latLng: [number, number]; name: string }),
			servers,
		}));
	return {
		allTime,
		last24h,
		markerSource: live ? "heartbeat" : "legacy",
		markers,
	};
}
