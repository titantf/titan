import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";

import { amount } from "../words";

/**
 * One member's part of a contract, drawn from nothing to the cap: a notch at
 * the minimum (what earns the rewards) and a wall at the cap (what one
 * member can add at most). The two rules, shown where they apply.
 */
export function ShareBar({
	cap,
	className,
	counted,
	minimum,
	unit,
}: {
	cap: number;
	className?: string;
	counted: number;
	minimum: number;
	unit: string;
}) {
	const earned = counted >= minimum;
	const full = counted >= cap;
	let note = `${amount(minimum - counted)} more to earn rewards`;
	if (full) {
		note = "Cap reached";
	} else if (earned) {
		note = "Rewards earned";
	}
	return (
		<div className={cn("flex items-center gap-2.5", className)}>
			<span className="w-7 shrink-0 font-semibold text-xs">You</span>
			<div
				aria-label={`Your share: ${amount(counted)} ${unit}. Minimum ${amount(minimum)}, cap ${amount(cap)}.`}
				aria-valuemax={cap}
				aria-valuemin={0}
				aria-valuenow={counted}
				className="relative h-2 min-w-10 flex-1 rounded-l-[3px] border-foreground/60 border-r-2 bg-tint-strong"
				role="progressbar"
			>
				<div
					className={cn(
						"h-full rounded-l-[3px] transition-[width] duration-500 motion-reduce:transition-none",
						earned ? "bg-success" : "bg-muted-foreground"
					)}
					style={{ width: `${Math.min(100, (counted / cap) * 100)}%` }}
				/>
				<span
					aria-hidden="true"
					className="absolute -inset-y-1 w-0.5 bg-foreground/60"
					style={{ left: `${(minimum / cap) * 100}%` }}
				/>
			</div>
			<span
				className={cn(
					"inline-flex shrink-0 items-center gap-1 text-xs tabular-nums",
					earned ? "font-medium" : "text-muted-foreground"
				)}
			>
				{earned ? (
					<CheckIcon aria-hidden="true" className="size-3.5 text-success" />
				) : null}
				<span className="font-semibold text-foreground">{amount(counted)}</span>
				<span>· {note}</span>
			</span>
		</div>
	);
}
