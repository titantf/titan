"use client";

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";

import { useRelativeTime } from "@/components/site/relative-time";
import { formatDateTime } from "@/lib/format";

/** Live relative timestamp (legacy livestamp) with the absolute date on hover. */
export function TimeAgo({
	date,
	className,
}: {
	date: string;
	className?: string;
}) {
	const { iso, label } = useRelativeTime(date);
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<time className={className} dateTime={iso} suppressHydrationWarning />
				}
			>
				{label}
			</TooltipTrigger>
			<TooltipContent>{formatDateTime(date)}</TooltipContent>
		</Tooltip>
	);
}
