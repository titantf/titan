const REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/g;

/** Escape user text for a literal match inside a `RegExp` / `$regex`. */
export const escapeRegex = (text: string): string =>
	text.replace(REGEX_SPECIALS, "\\$&");

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

/** A 24-hex-character ObjectId string (route params, payload refs). */
export const isObjectIdString = (value: unknown): value is string =>
	typeof value === "string" && OBJECT_ID_RE.test(value);
