"use client";

import type { BookCount } from "@hype/contracts/mission-book";
import {
	Progress,
	ProgressLabel,
	ProgressValue,
} from "@hype/ui/components/progress";

import { formatNumberFull } from "@/lib/format";

/** "x of y" with a bar, in the MvM Book (#4074). */
export function BookBar({
	className,
	count: { done, of },
	label,
}: {
	className?: string;
	count: BookCount;
	label: string;
}) {
	return (
		<Progress
			className={className}
			getAriaValueText={() => `${done} of ${of}`}
			max={Math.max(of, 1)}
			value={done}
		>
			<ProgressLabel>{label}</ProgressLabel>
			<ProgressValue>
				{() => `${formatNumberFull(done)} / ${formatNumberFull(of)}`}
			</ProgressValue>
		</Progress>
	);
}
