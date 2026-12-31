"use client";

import { cn } from "@hype/ui/lib/utils";

import { RelativeTime } from "@/components/site/relative-time";
import { useShownZone } from "@/hooks/use-viewer-zone";
import {
	formatUtcDate,
	formatUtcDateTime,
	formatViewerDate,
	formatViewerDateTime,
} from "@/lib/utc";

/**
 * A time in the staff console, on the viewer's clock (the zone in Settings),
 * with "3 hours ago" underneath and the UTC time on hover. `utcDay` is for a
 * day that is the same for everybody (patch notes, an all-day event): its UTC
 * date, never shifted. `line` keeps both in the line of text they stand in
 * ("28 Dec 2026, 21:04 UTC · 5 minutes ago"). Empty → `empty` (default "Never").
 */
export function StaffTime({
	date,
	empty = "Never",
	relative = true,
	dateOnly = false,
	utcDay = false,
	line = false,
	className,
}: {
	date: string | number | Date | null | undefined;
	empty?: string;
	relative?: boolean;
	dateOnly?: boolean;
	utcDay?: boolean;
	line?: boolean;
	className?: string;
}) {
	// The React Compiler would keep the old text: it cannot see that the
	// formatters read the viewer's zone (#1476).
	"use no memo";
	// A new zone draws the time anew: React keeps the server's UTC text (#1476).
	const zone = useShownZone();
	const viewer = dateOnly ? formatViewerDate : formatViewerDateTime;
	const text = utcDay ? formatUtcDate(date) : viewer(date);
	if (!(date && text)) {
		return <span className="text-muted-foreground">{empty}</span>;
	}
	const time = (
		<time
			className={line ? "whitespace-nowrap tabular-nums" : "block tabular-nums"}
			dateTime={new Date(date).toISOString()}
			key={zone}
			suppressHydrationWarning
			title={formatUtcDateTime(date)}
		>
			{text}
		</time>
	);
	if (line) {
		return (
			<span className={className}>
				{time}
				{relative ? (
					<>
						{" · "}
						<RelativeTime className="whitespace-nowrap" date={date} />
					</>
				) : null}
			</span>
		);
	}
	return (
		<span className={cn("block whitespace-nowrap leading-tight", className)}>
			{time}
			{relative ? (
				<RelativeTime
					className="block text-[max(0.8125em,0.6875rem)] text-muted-foreground"
					date={date}
				/>
			) : null}
		</span>
	);
}
