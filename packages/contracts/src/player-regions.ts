// Player regions: which regional leaderboard a player belongs to.
//
// THE RULE: a player's region is the region of the country on their profile
// (`Profile.country`, from Steam). A player with no country, or with a code
// this file does not list, has no region and is ranked on the Global board
// only. Where somebody plays does not matter: a country changes rarely, play
// time moves every day, and a rank that jumps between boards is not a rank.
//
// Regions are continental groups for players, NOT the game server region
// codes (SEA, EU, US, BR, UK, AU, RU): a British or Russian player is in
// Europe, a Canadian or Mexican player in North America. The first five
// regions are the ones with game servers; "asia" and "mea" hold every other
// country, so that each known country code maps to exactly one region.
//
// Pure and import-free (no zod, no server code): clients, the API and game
// features all read the rule from here. Do not copy the map anywhere else.

/** Player-facing regions, in display order. */
export const PLAYER_REGIONS = [
	{ id: "sea", name: "Southeast Asia" },
	{ id: "eu", name: "Europe" },
	{ id: "na", name: "North America" },
	{ id: "sa", name: "South America" },
	{ id: "oce", name: "Oceania" },
	{ id: "asia", name: "Asia" },
	{ id: "mea", name: "Middle East and Africa" },
] as const;

/** Region id: the value of `?region=` and of every `region` field in the API. */
export type PlayerRegion = (typeof PLAYER_REGIONS)[number]["id"];

/**
 * ISO 3166-1 alpha-2 codes per region (the 243 codes the site knows: the
 * server's `COUNTRY_NAMES`; `apps/server` tests that the two lists match).
 * Territories follow the group around them, uninhabited ones the nearest.
 */
const REGION_COUNTRIES: Readonly<Record<PlayerRegion, string>> = {
	// East, South and Central Asia.
	asia: "AF BD BT CN HK IN IO JP KG KP KR KZ LK MN MO MV NP PK TJ TM TW UZ",
	// Europe with the United Kingdom, Russia, Turkey and the Caucasus.
	eu:
		"AD AL AM AT AX AZ BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GE GG GI " +
		"GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU " +
		"SE SI SJ SK SM TR UA VA",
	// The Middle East and all of Africa.
	mea:
		"AE BH IL IQ IR JO KW LB OM PS QA SA SY YE " +
		"AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE " +
		"KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO ST SZ " +
		"TD TF TG TN TZ UG YT ZA ZM ZW",
	// North and Central America and the Caribbean.
	na:
		"AG AI AN BB BM BS BZ CA CR CU DM DO GD GL GP GT HN HT JM KN KY LC MQ MS " +
		"MX NI PA PM PR SV TC TT UM US VC VG VI",
	// Australia, New Zealand and the Pacific islands (and Antarctica).
	oce:
		"AQ AS AU CC CK CX FJ FM GU HM KI MH MP NC NF NR NU NZ PF PG PN PW SB TK " +
		"TO TV VU WF WS",
	// South America and the South Atlantic islands.
	sa: "AR BO BR BV CL CO EC FK GF GS GY PE PY SR UY VE",
	// The eleven ASEAN countries and Timor-Leste.
	sea: "BN ID KH LA MM MY PH SG TH TL VN",
};

const BY_REGION = new Map<PlayerRegion, readonly string[]>(
	PLAYER_REGIONS.map((region) => [
		region.id,
		REGION_COUNTRIES[region.id].split(" ").sort(),
	])
);

const BY_COUNTRY = new Map<string, PlayerRegion>();
for (const [region, codes] of BY_REGION) {
	for (const code of codes) {
		BY_COUNTRY.set(code, region);
	}
}

const NAMES = new Map<string, string>(
	PLAYER_REGIONS.map((region) => [region.id, region.name])
);

/** True for a region id of `PLAYER_REGIONS` (exact, lower case). */
export function isPlayerRegion(value: unknown): value is PlayerRegion {
	return typeof value === "string" && NAMES.has(value);
}

/** Display name of a region ("Southeast Asia"). */
export function playerRegionName(region: PlayerRegion): string {
	return NAMES.get(region) ?? region;
}

/**
 * The region of a country: THE rule for which regional board a player is on.
 * `code` is an ISO 3166-1 alpha-2 code in any case ("sg", "SG"); `null` for an
 * empty, malformed or unknown code (that player is on the Global board only).
 */
export function regionOfCountry(
	code: string | null | undefined
): PlayerRegion | null {
	if (typeof code !== "string") {
		return null;
	}
	return BY_COUNTRY.get(code.trim().toUpperCase()) ?? null;
}

/** Upper-case ISO codes of a region, sorted A to Z (empty for an unknown id). */
export function countriesOfRegion(region: PlayerRegion): readonly string[] {
	return BY_REGION.get(region) ?? [];
}

/** Every country code that has a region, sorted A to Z. */
export function regionCountryCodes(): string[] {
	return [...BY_COUNTRY.keys()].sort();
}
