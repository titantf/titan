"use client";

import { cn } from "@hype/ui/lib/utils";

import { RelativeTime } from "@/components/site/relative-time";
import {
	formatUtcDate,
	formatUtcDateTime,
	formatViewerDateTime,
} from "@/lib/utc";

/**
 * A time in the staff console: the UTC date and time (same for every staff
 * member), "3 hours ago" underneath, and the viewer's own clock on hover.
 * Empty → `empty` (default "Never").
 */
export function StaffTime({
	date,
	empty = "Never",
	relative = true,
	dateOnly = false,
	className,
}: {
	date: string | number | Date | null | undefined;
	empty?: string;
	relative?: boolean;
	dateOnly?: boolean;
	className?: string;
}) {
	const text = dateOnly ? formatUtcDate(date) : formatUtcDateTime(date);
	if (!(date && text)) {
		return <span className="text-muted-foreground">{empty}</span>;
	}
	return (
		<span className={cn("block whitespace-nowrap leading-tight", className)}>
			<time
				className="block tabular-nums"
				dateTime={new Date(date).toISOString()}
				suppressHydrationWarning
				title={`Your time: ${formatViewerDateTime(date)}`}
			>
				{text}
			</time>
			{relative ? (
				<RelativeTime
					className="block text-[0.8125em] text-muted-foreground"
					date={date}
				/>
			) : null}
		</span>
	);
}
