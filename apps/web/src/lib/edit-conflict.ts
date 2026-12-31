// Two staff members on one form: what a save says it started from, and what
// the form does when the server answers that somebody else was faster. Used by
// the Item Editor, the daily deals, the daily drop and the shop bundles
// (#5795, #5850); the server's half is its lib/unseen-changes.ts.
import { ApiError } from "@/lib/api-client";

type Group = Record<string, unknown>;

const isGroup = (value: unknown): value is Group =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const same = (a: unknown, b: unknown) =>
	JSON.stringify(a) === JSON.stringify(b);

/** The values the changed fields had when the form loaded them. */
export const seenFields = <T extends object>(
	changed: Partial<T>,
	opened: Partial<T>
): Partial<T> =>
	Object.fromEntries(
		Object.entries(opened).filter(([field]) => field in changed)
	) as Partial<T>;

/** The stored values such a refusal names, or null for another error. */
export function storedMeanwhile<T extends object>(
	error: unknown,
	code = "CHANGED_MEANWHILE"
): Partial<T> | null {
	if (!(error instanceof ApiError && error.code === code)) {
		return null;
	}
	const details = error.details as { stored?: Partial<T> } | undefined;
	return details?.stored ?? {};
}

/**
 * The form when what is saved goes from `from` to `to`: a field that still
 * says what was saved follows, one with typed changes stays as typed. A list
 * is one field.
 */
export function followSaved<D extends object>(draft: D, from: D, to: D): D {
	const [old, next] = [from as Group, to as Group];
	return Object.fromEntries(
		Object.entries(draft).map(([field, value]) => {
			const [before, after] = [old[field], next[field]];
			if (isGroup(value) && isGroup(before) && isGroup(after)) {
				return [field, followSaved(value, before, after)];
			}
			return [field, same(value, before) ? after : value];
		})
	) as D;
}
