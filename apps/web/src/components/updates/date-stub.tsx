"use client";

import { useShownZone } from "@/hooks/use-viewer-zone";

/**
 * Day, month and year of an entry, large day first: the UTC day, or with
 * `local` the viewer's (UTC until the page runs in the browser).
 */
export function DateStub({
	date,
	local,
	showYear,
}: {
	date: string;
	local: boolean;
	showYear: boolean;
}) {
	const shown = useShownZone();
	const d = new Date(date);
	const part = (options: Intl.DateTimeFormatOptions) =>
		new Intl.DateTimeFormat("en-US", {
			...options,
			timeZone: local ? shown : "UTC",
		}).format(d);
	return (
		<div aria-hidden className="upd-stub">
			<span className="upd-stub-day">{part({ day: "numeric" })}</span>
			<span className="upd-stub-month">{part({ month: "short" })}</span>
			{showYear ? (
				<span className="upd-stub-year">{part({ year: "numeric" })}</span>
			) : null}
		</div>
	);
}
