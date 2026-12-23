"use client";

import { useShownZone } from "@/hooks/use-viewer-zone";
import { type DateInput, validDate } from "@/lib/utc";
import { zonedFormat, zoneLabel } from "@/lib/zone";

/** One format twice: in UTC, and on the viewer's clock. */
const both = (options: Intl.DateTimeFormatOptions) => ({
	utc: new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }),
	viewer: zonedFormat("en-US", options),
});

const FORMATS = {
	/** "Mar 4, 2026" */
	date: both({ day: "numeric", month: "short", year: "numeric" }),
	/** "Mar 4" */
	day: both({ day: "numeric", month: "short" }),
	/** "Mar 4, 2026, 3:07 PM SGT" */
	time: both({
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
		month: "short",
		year: "numeric",
	}),
};

/**
 * A moment (a ban, a news post, a sign-up) as a date in the viewer's time
 * zone, for text the server renders too: the server and the hydrating
 * browser print the UTC date, then the browser its own (#1476). A day that is
 * the same for everybody (a season, a patch-notes day) is `formatDayUtc`.
 * No date renders nothing.
 */
export function ViewerDate({
	at,
	className,
	format = "date",
}: {
	at: DateInput;
	className?: string;
	format?: keyof typeof FORMATS;
}) {
	const zone = useShownZone();
	const date = validDate(at);
	if (!date) {
		return null;
	}
	const text = FORMATS[format][zone === "UTC" ? "utc" : "viewer"].format(date);
	const shown = format === "time" ? `${text} ${zoneLabel(date, zone)}` : text;
	return (
		// Suppressed for the space before AM/PM, which differs between engines.
		<time
			className={className}
			dateTime={date.toISOString()}
			suppressHydrationWarning
		>
			{shown}
		</time>
	);
}
