import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";

import { amount } from "../words";

/** What the bar says next to the number. */
function shareNote(
	counted: number,
	cap: number,
	minimum: number | undefined
): string {
	if (counted >= cap) {
		return "Cap reached";
	}
	if (minimum === undefined) {
		return `${amount(cap - counted)} more to your cap`;
	}
	return counted >= minimum
		? "Rewards earned"
		: `${amount(minimum - counted)} more to earn rewards`;
}

/**
 * One member's part of a contract, drawn from nothing to the cap: a notch at
 * the minimum (what earns the rewards) and a wall at the cap (what one
 * member can add at most). The two rules, shown where they apply. Contracts
 * that pay no rewards have no `minimum`, and no notch.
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
	minimum?: number;
	unit: string;
}) {
	const earned = counted >= (minimum ?? cap);
	const limits =
		minimum === undefined
			? `Cap ${amount(cap)}.`
			: `Minimum ${amount(minimum)}, cap ${amount(cap)}.`;
	return (
		<div
			className={cn(
				"flex items-center gap-2.5 max-[19rem]:flex-wrap",
				className
			)}
		>
			<span className="w-7 shrink-0 font-semibold text-xs">You</span>
			<div
				aria-label={`Your share: ${amount(counted)} ${unit}. ${limits}`}
				aria-valuemax={cap}
				aria-valuemin={0}
				aria-valuenow={counted}
				className="relative h-2 min-w-10 flex-1 rounded-l-[3px] bg-tint-strong"
				role="progressbar"
			>
				<div
					className={cn(
						"h-full rounded-l-[3px] transition-[width] duration-500 motion-reduce:transition-none",
						earned || minimum === undefined
							? "bg-success"
							: "bg-muted-foreground"
					)}
					style={{ width: `${Math.min(100, (counted / cap) * 100)}%` }}
				/>
				{minimum === undefined ? null : (
					<span
						aria-hidden="true"
						className="absolute -inset-y-1 w-0.5 bg-foreground/60"
						style={{ left: `${(minimum / cap) * 100}%` }}
					/>
				)}
				<span
					aria-hidden="true"
					className="absolute -inset-y-0.5 right-0 w-0.5 bg-foreground/60"
				/>
			</div>
			<span
				className={cn(
					"inline-flex shrink-0 items-center gap-1 text-xs tabular-nums max-[19rem]:shrink max-[19rem]:flex-wrap",
					earned ? "font-medium" : "text-muted-foreground"
				)}
			>
				{earned ? (
					<CheckIcon aria-hidden="true" className="size-3.5 text-success" />
				) : null}
				<span className="font-semibold text-foreground">{amount(counted)}</span>
				<span>· {shareNote(counted, cap, minimum)}</span>
			</span>
		</div>
	);
}
