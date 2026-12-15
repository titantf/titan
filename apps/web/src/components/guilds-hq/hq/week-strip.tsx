import {
	DAY_MS,
	DAY_NAMES,
	dayOfWeek,
	weekStart,
} from "@hype/contracts/guilds-week";
import { cn } from "@hype/ui/lib/utils";

/**
 * The week as seven days: gone, today (filled as far as the day has run),
 * and still to come. Monday is marked: that is when everything resets.
 */
export function WeekStrip({
	className,
	nowMs,
}: {
	className?: string;
	nowMs: number;
}) {
	const today = dayOfWeek(nowMs);
	const intoDay = ((nowMs - weekStart(nowMs)) % DAY_MS) / DAY_MS;
	return (
		<ol
			aria-label={`Week: ${DAY_NAMES[today]} is today. Resets Monday 00:00 UTC.`}
			className={cn("flex gap-1", className)}
		>
			{DAY_NAMES.map((name, day) => {
				let fill = 0;
				if (day < today) {
					fill = 1;
				} else if (day === today) {
					fill = Math.max(0.12, intoDay);
				}
				return (
					<li aria-hidden="true" className="min-w-0 flex-1" key={name}>
						<span
							className={cn(
								"block h-2 overflow-hidden rounded-[3px] bg-tint-strong",
								day === today && "ring-1 ring-foreground/70"
							)}
						>
							<span
								className="block h-full bg-(--guild)"
								style={{ width: `${fill * 100}%` }}
							/>
						</span>
						<span
							className={cn(
								"mt-1 block text-center text-[10px] leading-none",
								day === today
									? "font-semibold text-foreground"
									: "text-muted-foreground"
							)}
						>
							{name}
						</span>
					</li>
				);
			})}
		</ol>
	);
}
