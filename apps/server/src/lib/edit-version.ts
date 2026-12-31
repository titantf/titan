// Two staff members with the same row open (titantf/titan#5426). A row's
// version is the time of its last change. An edit names the version it began
// with and saves only while the row still has it.
import { conflict } from "./errors";

/** The version an edit began with: null when the row had none. */
export type EditVersion = Date | null | undefined;

/** The version of a row, as the staff list sends it. */
export const versionOf = (row: { updatedAt?: Date | null }): string | null =>
	row.updatedAt?.toISOString() ?? null;

/** Finds the row only while nobody changed it. No version: always. */
export const versionFilter = (seen: EditVersion): { updatedAt?: Date } =>
	// `null` finds a row without the field, which the row type cannot say.
	seen === undefined ? {} : { updatedAt: seen as Date };

/** Always later than the one it replaces, also within one millisecond. */
export const nextVersion = (seen: EditVersion): Date =>
	new Date(Math.max(Date.now(), seen ? seen.getTime() + 1 : 0));

export const changedMeanwhile = (what: string) =>
	conflict(
		`Somebody changed this ${what} while you had it open. Your text was not saved. Copy it, then open the ${what} again.`
	);
