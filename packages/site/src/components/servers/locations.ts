/**
 * Where the server machines are, by the registry's `countryId` (the legacy
 * codes: SG, FR, DE, FI, NY, VA, and more; US servers are "US" since #1197). A code missing here still lists
 * its servers; it only has no pin on the ping map.
 */
export interface ServerLocation {
	/** Side of the pin its label sits on, so close pins do not overlap. */
	anchor: "left" | "right";
	label: string;
	lat: number;
	lng: number;
}

const at = (
	label: string,
	lat: number,
	lng: number,
	anchor: ServerLocation["anchor"] = "right"
): ServerLocation => ({ anchor, label, lat, lng });

const LOCATIONS: Readonly<Record<string, ServerLocation>> = {
	AE: at("Dubai", 25.2, 55.27),
	AU: at("Sydney", -33.87, 151.21, "left"),
	BR: at("São Paulo", -23.55, -46.63),
	CA: at("Montreal", 45.5, -73.57),
	DE: at("Germany", 49.45, 11.08),
	FI: at("Finland", 60.17, 24.94),
	FR: at("France", 50.99, 2.13, "left"),
	GB: at("London", 51.51, -0.13, "left"),
	HK: at("Hong Kong", 22.32, 114.17),
	IL: at("Chicago", 41.88, -87.63, "left"),
	IN: at("Mumbai", 19.08, 72.88, "left"),
	JP: at("Tokyo", 35.68, 139.69),
	KR: at("Seoul", 37.57, 126.98, "left"),
	LA: at("Los Angeles", 34.05, -118.24, "left"),
	MY: at("Kuala Lumpur", 3.14, 101.69, "left"),
	NL: at("Amsterdam", 52.37, 4.9),
	NY: at("New York", 40.71, -74.01),
	PL: at("Warsaw", 52.23, 21.01),
	RU: at("Moscow", 55.76, 37.62),
	SE: at("Stockholm", 59.33, 18.07, "left"),
	SG: at("Singapore", 1.35, 103.82),
	TX: at("Dallas", 32.78, -96.8, "left"),
	UK: at("London", 51.51, -0.13, "left"),
	// Every US server runs in Azure East US (Virginia): "Virginia, US" (#1197).
	US: at("Virginia", 37.43, -78.66, "left"),
	VA: at("Virginia", 37.43, -78.66, "left"),
	WA: at("Seattle", 47.61, -122.33, "left"),
	ZA: at("Johannesburg", -26.2, 28.05),
};

export const locationOf = (
	countryId: string | null | undefined
): ServerLocation | null =>
	LOCATIONS[(countryId ?? "").trim().toUpperCase()] ?? null;
