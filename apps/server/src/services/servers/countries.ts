// Profile.country (a legacy country NAME in one of several spellings, or the
// ISO2 code of a new Steam sign-up) → ISO2. One table for the whole server:
// stats/countries.
import { countryCode } from "../stats/countries";

/** Stored country value → ISO2, or null when it names no country. */
export const countryCodeOf = (
	value: string | null | undefined
): string | null => countryCode(value);
