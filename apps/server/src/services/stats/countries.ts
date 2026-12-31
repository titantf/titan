import { COUNTRY_NAMES } from "./country-names";

/**
 * Codes the legacy table lacks: newer ISO 3166 entries and Kosovo's
 * user-assigned XK.
 */
const EXTRA_NAMES: Readonly<Record<string, string>> = {
	AW: "Aruba",
	BL: "Saint Barthélemy",
	BQ: "Caribbean Netherlands",
	MF: "Saint Martin",
	SS: "South Sudan",
	SX: "Sint Maarten",
	XK: "Kosovo",
};

/** Common names, shown instead of the legacy table's formal or dated ones. */
const DISPLAY_NAMES: Readonly<Record<string, string>> = {
	AX: "Åland Islands",
	BN: "Brunei",
	CD: "DR Congo",
	CI: "Côte d'Ivoire",
	CZ: "Czechia",
	FK: "Falkland Islands",
	FM: "Micronesia",
	IR: "Iran",
	KP: "North Korea",
	KR: "South Korea",
	LA: "Laos",
	LY: "Libya",
	MD: "Moldova",
	MK: "North Macedonia",
	MO: "Macao",
	PS: "Palestine",
	RU: "Russia",
	SY: "Syria",
	SZ: "Eswatini",
	TZ: "Tanzania",
	VA: "Vatican City",
	VG: "British Virgin Islands",
	VI: "U.S. Virgin Islands",
};

/**
 * Other spellings real profiles hold (the legacy site took the name from
 * whichever GeoIP database it used that year), in the stored case.
 */
const STORED_ALIASES: Readonly<Record<string, readonly string[]>> = {
	AX: ["Åland"],
	CD: ["Congo, The Democratic Republic of the"],
	// Split up in 2010. Browsers call its old code Curaçao too.
	CW: ["AN", "Netherlands Antilles"],
	FR: ["France, Metropolitan"],
	JO: ["Hashemite Kingdom of Jordan"],
	LT: ["Republic of Lithuania"],
	MD: ["Republic of Moldova"],
	RE: ["Reunion"],
	TW: ["Taiwan, Province of China"],
};

/** Stored values that are no country (GeoIP placeholders and regions). */
const NOT_A_COUNTRY: ReadonlySet<string> = new Set([
	"",
	"anonymous proxy",
	"asia/pacific region",
	"europe",
	"geoip city edition, rev 1",
	"geoip country edition",
	"satellite provider",
	"unknown country",
]);

/** Every known name of a code, in the stored case (code → names). */
const NAMES_BY_CODE = new Map<string, string[]>();
for (const table of [COUNTRY_NAMES, EXTRA_NAMES, DISPLAY_NAMES]) {
	for (const [code, name] of Object.entries(table)) {
		NAMES_BY_CODE.set(code, [...(NAMES_BY_CODE.get(code) ?? []), name]);
	}
}
for (const [code, names] of Object.entries(STORED_ALIASES)) {
	NAMES_BY_CODE.set(code, [...(NAMES_BY_CODE.get(code) ?? []), ...names]);
}

const BY_NAME = new Map<string, string>();
for (const [code, names] of NAMES_BY_CODE) {
	for (const name of names) {
		BY_NAME.set(name.toLowerCase(), code);
	}
}

/** True for an upper-case ISO2 code the site knows (country and region boards). */
export const isKnownCountryCode = (code: string): boolean =>
	NAMES_BY_CODE.has(code);

const ISO2 = /^[A-Za-z]{2}$/;

/**
 * Values that mean "no country": '', the legacy 'Unknown Country' and the
 * GeoIP placeholders ("Anonymous Proxy", "Europe").
 */
export function isUnknownCountry(value: string | null | undefined): boolean {
	return NOT_A_COUNTRY.has((value ?? "").trim().toLowerCase());
}

/**
 * Profile.country holds either a legacy country NAME ("Germany", in any of
 * the spellings the legacy site stored) or, for new Steam sign-ups, an ISO2
 * code ("DE"). Returns the ISO2 code (null if unknown).
 */
export function countryCode(value: string | null | undefined): string | null {
	const v = (value ?? "").trim();
	if (isUnknownCountry(v)) {
		return null;
	}
	if (ISO2.test(v)) {
		const upper = v.toUpperCase();
		// An old code ("AN") is one of the names of the country it is now.
		return NAMES_BY_CODE.has(upper)
			? upper
			: (BY_NAME.get(v.toLowerCase()) ?? null);
	}
	return BY_NAME.get(v.toLowerCase()) ?? null;
}

/**
 * Display name for a stored country value: the common name of its code
 * ("Russian Federation" and "RU" both give "Russia"), '' for no country, and
 * the value itself when it is a name no table knows.
 */
export function countryName(value: string | null | undefined): string {
	const code = countryCode(value);
	if (code) {
		return (
			DISPLAY_NAMES[code] ?? EXTRA_NAMES[code] ?? COUNTRY_NAMES[code] ?? code
		);
	}
	return isUnknownCountry(value) ? "" : (value ?? "").trim();
}

/**
 * Every Profile.country value that means the same country as `value`: the
 * value itself, its ISO2 code and all known names. For `$in` filters, so a
 * player stored as "Russia" ranks with the ones stored as "Russian
 * Federation" and "RU". Empty for no country and for an unknown code.
 */
export function countryStoredValues(
	value: string | null | undefined
): string[] {
	const v = (value ?? "").trim();
	if (isUnknownCountry(v)) {
		return [];
	}
	const code = countryCode(v);
	if (!code && ISO2.test(v)) {
		// A two-letter value the site does not know is no country.
		return [];
	}
	return [
		...new Set([
			v,
			...(code ? [code, ...(NAMES_BY_CODE.get(code) ?? [])] : []),
		]),
	];
}

/** `{ code, name }` of a stored country value, as the API returns it. */
export function countryRef(value: string | null | undefined): {
	code: string | null;
	name: string;
} {
	return { code: countryCode(value), name: countryName(value) };
}
