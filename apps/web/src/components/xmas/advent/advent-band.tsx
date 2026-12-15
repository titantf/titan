import type { AdventState } from "@hype/contracts/advent";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";

import { XMAS } from "../shared/season";
import { bandLine } from "./copy";

/** A small window: lit when today's door can be opened, dark otherwise. */
function WindowMark({ lit }: { lit: boolean }) {
	return (
		<svg
			aria-hidden="true"
			className="h-7 w-6 shrink-0"
			viewBox="0 0 24 28"
			xmlns="http://www.w3.org/2000/svg"
		>
			<rect fill={XMAS.sky} height="28" rx="4" width="24" />
			<rect
				fill={lit ? XMAS.warm : XMAS.ink}
				height="20"
				rx="1.5"
				width="16"
				x="4"
				y="4"
			/>
			<path d="M12 4 V24 M4 13 H20" stroke={XMAS.sky} strokeWidth="2" />
			<rect fill={XMAS.snow} height="3" rx="1.5" width="20" x="2" y="23" />
		</svg>
	);
}

/**
 * One row that leads to the advent calendar, shown only while it is open:
 * "Advent calendar: door 12 is ready" or "12 of 30 minutes played today".
 * Renders nothing without a calendar, so entry points hide themselves.
 */
export function AdventBand({
	state,
	className,
}: {
	state: AdventState | null;
	className?: string;
}) {
	const line = state ? bandLine(state) : null;
	if (!(state && line)) {
		return null;
	}
	const ready = state.calendar?.doors.some(
		(d) => d.state === "ready" || d.snowReady
	);
	return (
		<Link
			className={cn(
				"group flex items-center gap-3 rounded-2xl bg-tint px-4 py-2 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
				className
			)}
			href="/advent"
		>
			<WindowMark lit={Boolean(ready)} />
			<span className="line-clamp-2 min-w-0 flex-1 text-sm">
				<span className="font-bold">Advent calendar:</span>{" "}
				<span className="text-muted-foreground">{line}</span>
			</span>
			<ArrowRightIcon
				aria-hidden="true"
				className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
			/>
		</Link>
	);
}
