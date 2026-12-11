import { z } from "zod";

const HAS_ZONE_RE = /(?:[zZ]|[+-]\d\d:?\d\d)$/u;

/**
 * A request date-time: ISO 8601 with a zone (`2026-10-01T10:00:00Z`,
 * `…+08:00`), documented as `format: date-time`. Zone-less ISO
 * (`2026-10-01T10:00`, the value of an `<input type="datetime-local">`) is
 * still accepted as UTC until 2027-01-31 (deprecated). Epoch numbers and free
 * text ("Oct 1 2026", parsed in the server's local zone by `z.coerce.date()`)
 * are rejected.
 */
export const isoDateTimeSchema = z
	.union([
		z.iso.datetime({ offset: true }),
		z.iso.datetime({ local: true }).describe("Deprecated: zone-less = UTC"),
	])
	.transform(
		(value) => new Date(HAS_ZONE_RE.test(value) ? value : `${value}Z`)
	);
