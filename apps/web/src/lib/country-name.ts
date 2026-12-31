const REGION_NAMES = new Intl.DisplayNames(["en"], { type: "region" });

/** "SG" -> "Singapore"; an unknown code stays as it is. */
export function countryName(code: string): string {
	try {
		return REGION_NAMES.of(code.toUpperCase()) ?? code;
	} catch {
		return code;
	}
}
