"use client";

import type { BookCount } from "@hype/contracts/mission-book";
import { cn } from "@hype/ui/lib/utils";

import { CountStepper } from "@/components/steps/stepper";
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
		<div className={cn("space-y-2", className)}>
			<p className="flex items-baseline justify-between gap-3 text-sm">
				<span className="font-medium">{label}</span>
				<span className="text-muted-foreground tabular-nums">
					{formatNumberFull(done)} / {formatNumberFull(of)}
				</span>
			</p>
			<CountStepper label={label} max={Math.max(of, 1)} value={done} />
		</div>
	);
}
