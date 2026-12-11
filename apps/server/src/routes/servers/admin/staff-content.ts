// Shared by the maps and commands staff routes (./maps, ./map-requests,
// ./commands): response schemas, the case-insensitive name lookup and the
// wording of their staff log rows.
import { z } from "zod";

export const okResponse = z.object({ ok: z.literal(true) });

/** POST /maps/bulk and POST /commands/bulk (`StaffBulkAddResult`). */
export const bulkAddResponse = z.object({
	inserted: z.number().int().min(0),
	skipped: z.number().int().min(0),
});

/** Mongo collation that compares names without case ("CP_Dustbowl" = "cp_dustbowl"). */
export const IGNORE_CASE = { locale: "en", strength: 2 } as const;

const LOG_VALUE_MAX = 120;
const LOG_NAMES_MAX = 40;

/** A value quoted for the staff log; long text is cut. */
export const logValue = (value: string) =>
	`"${value.length > LOG_VALUE_MAX ? `${value.slice(0, LOG_VALUE_MAX)}...` : value}"`;

/** "a, b, c and 12 more" (bulk tools). */
export function logNames(names: readonly string[]): string {
	const shown = names.slice(0, LOG_NAMES_MAX).join(", ");
	const rest = names.length - LOG_NAMES_MAX;
	return rest > 0 ? `${shown} and ${rest} more` : shown;
}

/**
 * The fields that differ between two versions of a record, as
 * `name "a" -> "b", thumbnail "" -> "https://…"`. Empty when nothing changed.
 */
export function logChanges<K extends string>(
	/** Field → the word for it in the log; only these fields are compared. */
	labels: Record<K, string>,
	before: Record<NoInfer<K>, string>,
	after: Record<NoInfer<K>, string>
): string {
	return (Object.keys(labels) as K[])
		.filter((key) => before[key] !== after[key])
		.map(
			(key) =>
				`${labels[key]} ${logValue(before[key])} -> ${logValue(after[key])}`
		)
		.join(", ");
}
