/**
 * What a form draft in the tab's storage is made of (use-session-draft.ts).
 * Without React (unit-tested).
 */

/** Null while nobody is signed in: a draft always belongs to one account. */
export const draftKey = (
	form: string,
	userId: string | null | undefined,
	about = ""
): string | null => (userId ? `titan:${form}:${userId}:${about}` : null);

const HASH_SIZE = 2_147_483_647;

/**
 * A short mark of what an edit started from. In the key of its draft, so a
 * draft of an older version never goes over what was saved since.
 */
export function draftVersion(start: unknown): string {
	let hash = 7;
	for (const char of JSON.stringify(start)) {
		hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % HASH_SIZE;
	}
	return hash.toString(36);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** True when a saved part can stand where `start` stood. */
function fits(saved: unknown, start: unknown): boolean {
	if (start === null) {
		return saved === null || isObject(saved);
	}
	if (saved === null) {
		return isObject(start);
	}
	return (
		typeof saved === typeof start &&
		Array.isArray(saved) === Array.isArray(start)
	);
}

/** The parts of a saved draft the form still has; null without a draft. */
export function readDraft<T extends object>(
	raw: string | null,
	start: T
): Partial<T> | null {
	if (!raw) {
		return null;
	}
	try {
		const saved: unknown = JSON.parse(raw);
		if (!isObject(saved)) {
			return null;
		}
		const parts = Object.entries(start).filter(
			([name, value]) => name in saved && fits(saved[name], value)
		);
		return Object.fromEntries(
			parts.map(([name]) => [name, saved[name]])
		) as Partial<T>;
	} catch {
		return null;
	}
}
