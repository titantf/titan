/**
 * Where a Titan game server runs, as the short code players see ("US",
 * "DE", "HK"): always the ISO country, so every flag and country name lookup
 * reads it right. US states were used before (#1197): "VA" for Virginia read
 * as Vatican City. The code names the machine's place, not the players it is
 * for: a server's `region` (HK, US, EU, ...) stays the key of all grouping
 * logic (filter tabs, region pages, ping points, hop order, economy clocks,
 * `sv_region`).
 *
 * Three programs use this file: the website (`apps/server`, `apps/web`),
 * `tools/fleet` (imports it by relative path) and the game server's
 * `setup.sh`, through `game/server/places.tsv` that `scripts/gen-sp.ts`
 * writes from `SERVER_PLACES`. So it must stay free of imports.
 */

/** Host datacenter (Azure region, Alchemy/Hetzner location) to its place code. */
export const SERVER_PLACES: Readonly<Record<string, string>> = {
	ash: "US",
	australiaeast: "AU",
	centralus: "US",
	eastasia: "HK",
	eastus: "US",
	eastus2: "US",
	francecentral: "FR",
	fsn1: "DE",
	germanywestcentral: "DE",
	hel1: "FI",
	hil: "US",
	italynorth: "IT",
	japaneast: "JP",
	koreacentral: "KR",
	malaysiawest: "MY",
	nbg1: "DE",
	northcentralus: "US",
	northeurope: "IE",
	norwayeast: "NO",
	polandcentral: "PL",
	sin: "SG",
	southcentralus: "US",
	southeastasia: "SG",
	spaincentral: "ES",
	swedencentral: "SE",
	switzerlandnorth: "CH",
	uksouth: "GB",
	ukwest: "GB",
	westcentralus: "US",
	westeurope: "NL",
	westus: "US",
	westus2: "US",
	westus3: "US",
};

/** The place code of a host datacenter (`eastus` is "US"); "" when unknown. */
export function placeOfHost(location: string): string {
	const key = location.trim().toLowerCase();
	return Object.hasOwn(SERVER_PLACES, key) ? (SERVER_PLACES[key] ?? "") : "";
}

const PLACE_CODE = /^[A-Z]{2,3}$/;

/**
 * US state codes older registry rows still carry as their country ("VA",
 * #1138). On a US server they mean the United States: "VA" is Vatican City
 * to every flag and country lookup (#1197).
 */
const US_STATES = new Set([
	"AZ",
	"IA",
	"IL",
	"NY",
	"OR",
	"TX",
	"VA",
	"WA",
	"WY",
]);

/**
 * The place a server shows on every screen: its registry country code
 * (`GameServer.countryId`, "US" for a server in Virginia) when that is a
 * 2 or 3 letter code, else its region, else "". A legacy US state code on a
 * US server reads as "US".
 */
export function serverPlaceCode(server: {
	countryId?: string | null;
	region?: string | null;
}): string {
	const country = (server.countryId ?? "").trim().toUpperCase();
	const region = (server.region ?? "").trim().toUpperCase();
	if (PLACE_CODE.test(country)) {
		return region === "US" && US_STATES.has(country) ? "US" : country;
	}
	return region;
}
