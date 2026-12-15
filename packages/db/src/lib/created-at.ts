import { Types } from "mongoose";

/**
 * Import-safe dates. Rows of the legacy import may lack a date (no
 * `createdAt`, no `unlockAt`, a campaign without `startsAt`), and the PHP
 * site stored "unknown" as the Unix epoch (247k users carry `createdAt`
 * 1970-01-01). Every reader that turns a stored date into a wire value goes
 * through the helpers here, so none of them throws on such a row.
 */

/** A document as a reader gets it: `createdAt` may be absent on imported rows. */
export interface MaybeDated {
	_id: unknown;
	createdAt?: Date | null;
}

/**
 * The instant a stored value names, or null when it names none: null,
 * undefined, "", an unparsable value, and the legacy zero date (the epoch or
 * earlier, which the PHP site wrote for "unknown"). Strings and epoch
 * milliseconds are read as dates.
 */
export function dateOrNull(value: unknown): Date | null {
	let date: Date | null = null;
	if (value instanceof Date) {
		date = value;
	} else if (
		(typeof value === "string" && value !== "") ||
		typeof value === "number"
	) {
		date = new Date(value);
	}
	if (!date) {
		return null;
	}
	const time = date.getTime();
	return Number.isNaN(time) || time <= 0 ? null : date;
}

/** `dateOrNull` as an ISO string (the wire format of every DTO). */
export const isoOrNull = (value: unknown): string | null =>
	dateOrNull(value)?.toISOString() ?? null;

/**
 * When a document was created: its `createdAt`, else the time of its
 * ObjectId. Rows of the legacy import written before the importer set
 * timestamps (packages/migrate/src/timestamps.ts) have no `createdAt`; their
 * ObjectId holds the time the import wrote them, the same value the repair
 * script gives them. An `_id` that is not an ObjectId gives the Unix epoch.
 */
export function createdAtOf(doc: MaybeDated): Date {
	const { createdAt, _id } = doc;
	const stored = dateOrNull(createdAt);
	if (stored) {
		return stored;
	}
	if (_id instanceof Types.ObjectId) {
		return _id.getTimestamp();
	}
	if (
		typeof _id === "string" &&
		Types.ObjectId.isValid(_id) &&
		_id.length === 24
	) {
		return new Types.ObjectId(_id).getTimestamp();
	}
	return new Date(0);
}

/** `createdAtOf` as an ISO string (the wire format of every DTO). */
export const createdIsoOf = (doc: MaybeDated): string =>
	createdAtOf(doc).toISOString();
