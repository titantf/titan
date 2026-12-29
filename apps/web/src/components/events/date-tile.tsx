"use client";

import { cn } from "@hype/ui/lib/utils";

import { ZoneText } from "@/components/core/zone-text";

import { dateTile, shownStart } from "./utils";

/** A calendar page: the month on a red strip, the day large under it. */
export function DateTile({
	allDay = false,
	at,
	className,
}: {
	/** An all-day event: the date its maker picked, in every zone. */
	allDay?: boolean;
	at: string;
	className?: string;
}) {
	const tile = () => dateTile(shownStart({ allDay, startAt: at }));
	return (
		<span
			className={cn(
				"flex size-12 shrink-0 flex-col overflow-hidden rounded-xl bg-muted text-center max-[19rem]:h-auto max-[19rem]:min-h-12",
				className
			)}
		>
			<ZoneText className="bg-red-600 py-0.5 font-semibold text-[10px] text-white uppercase leading-tight tracking-wider">
				{() => tile().month}
			</ZoneText>
			<ZoneText className="flex flex-1 items-center justify-center font-display font-extrabold text-xl tabular-nums leading-none">
				{() => tile().day}
			</ZoneText>
		</span>
	);
}
