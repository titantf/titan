import { safeDateFormat, validDate } from "@/lib/utc";

const dateFmt = safeDateFormat(
	new Intl.DateTimeFormat("en-US", {
		day: "2-digit",
		month: "long",
		timeZone: "UTC",
		year: "numeric",
	})
);

/**
 * "January 05, 2026" (legacy `date("F d, Y")`). "Unknown" when the row has
 * no date (a campaign imported without dates sends "").
 */
export const formatLongDate = (iso: string | null | undefined): string =>
	dateFmt.format(iso);

/**
 * A campaign's dates: "January 05, 2026 to February 05, 2026". A date the
 * campaign does not have (one was imported without dates) is left out.
 */
export function formatDateRange(start: string, end: string): string {
	const from = validDate(start) ? formatLongDate(start) : "";
	const to = validDate(end) ? formatLongDate(end) : "";
	if (from && to) {
		return `${from} to ${to}`;
	}
	if (from) {
		return `From ${from}`;
	}
	return to ? `Until ${to}` : "";
}

const dateTimeFmt = safeDateFormat(
	new Intl.DateTimeFormat("en-US", {
		dateStyle: "medium",
		timeStyle: "short",
	})
);

export const formatDateTime = (iso: string | null | undefined): string =>
	dateTimeFmt.format(iso);
