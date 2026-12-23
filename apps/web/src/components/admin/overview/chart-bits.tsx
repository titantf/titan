"use client";

import { ChartTooltipContent } from "@hype/ui/components/chart";
import type { ComponentProps } from "react";

import { longDay } from "./format";

/** An area's fill: its colour at 35% at the top, fading to nothing. */
export function Fade({ color, id }: { color: string; id: string }) {
	return (
		<linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
			<stop offset="0%" stopColor={color} stopOpacity={0.35} />
			<stop offset="100%" stopColor={color} stopOpacity={0} />
		</linearGradient>
	);
}

/**
 * Tooltip body for a chart of days: the full date, then exact values.
 * Recharts hands it the hovered point's props.
 */
export function DayTooltip(props: ComponentProps<typeof ChartTooltipContent>) {
	return (
		<ChartTooltipContent
			{...props}
			className="border-0"
			labelFormatter={(_, payload) =>
				longDay(String(payload?.[0]?.payload?.day ?? ""))
			}
		/>
	);
}
