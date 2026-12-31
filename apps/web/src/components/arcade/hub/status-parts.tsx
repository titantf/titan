"use client";

import type { ReactNode } from "react";

import { formatDuration } from "@/components/casino/format";
import { Num } from "@/components/core/num";
import { useServerNow } from "@/hooks/use-server-now";

/** What a card shows of its game right now. */
export interface GameStatus {
	/** The one value that matters most, large. */
	big?: ReactNode;
	/** In place of the value when there is none: what to do next. */
	hint?: string;
	/** Small facts below it. */
	line?: ReactNode;
}

/** What stands behind the large value, smaller: "3 open flips". */
export function Unit({ children }: { children: ReactNode }) {
	return (
		<span className="font-medium font-sans text-muted-foreground text-sm">
			{children}
		</span>
	);
}

/** A number and its word: "1 player", "1,309 attempts". */
export function Count({
	n,
	one,
	other = `${one}s`,
}: {
	n: number;
	one: string;
	other?: string;
}) {
	const word = n === 1 ? one : other;
	return (
		<span>
			<Num value={n} /> {word}
		</span>
	);
}

const HOUR = 3600;
const MINUTE = 60;

/**
 * "draws in 4h 1m", and `ended` once the time is up. With an hour or more to
 * go it leaves out the seconds: their width made the line break and join
 * again, and every card below it jumped.
 */
export function Until({
	before,
	ended,
	to,
}: {
	before?: string;
	ended: string;
	to: string;
}) {
	const left = Math.round((Date.parse(to) - useServerNow()) / 1000);
	const shown = left >= HOUR ? left - (left % MINUTE) : left;
	const time = left > 0 ? formatDuration(shown) : ended;
	return (
		<span suppressHydrationWarning>
			{left > 0 && before ? `${before} ` : ""}
			<span className="tabular-nums" suppressHydrationWarning>
				{time}
			</span>
		</span>
	);
}
