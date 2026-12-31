import { flagFile } from "@/lib/flags";

import { locationOf } from "./locations";

/**
 * US state codes older registry rows still carry as their country. As country
 * codes they are other places: VA is Vatican City, IL Israel, LA Laos (#1197).
 */
const US_STATES: ReadonlySet<string> = new Set([
	"AZ",
	"IA",
	"IL",
	"LA",
	"NY",
	"OR",
	"TX",
	"VA",
	"WA",
	"WY",
]);

interface Place {
	countryId: string;
	flagId?: string | null;
}

/** The code whose flag a server shows: "MY", and "US" for one in Virginia. */
export function serverFlag({ countryId, flagId }: Place): string {
	const code = countryId.trim().toUpperCase();
	return US_STATES.has(code) ? "US" : flagId || code;
}

const COUNTRY_NAMES = new Intl.DisplayNames(["en"], { type: "region" });

/** "SG" is "Singapore"; "" and an unknown code are "". */
export function countryLabel(code: string): string {
	const known = flagFile(code)?.toUpperCase();
	if (!known) {
		return "";
	}
	try {
		return COUNTRY_NAMES.of(known) ?? "";
	} catch {
		return "";
	}
}

/**
 * Where a server is, in words, for the hint of its flag: "Kuala Lumpur,
 * Malaysia". A place that is its own country is said once ("Hong Kong").
 */
export function serverPlace(server: Place): string {
	const country = countryLabel(serverFlag(server));
	const city = locationOf(server.countryId)?.label;
	if (!city) {
		return country || server.countryId;
	}
	return country && !country.startsWith(city) ? `${city}, ${country}` : city;
}
