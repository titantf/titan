"use client";

import { useEffect, useState } from "react";

import { useNow } from "@/hooks/use-now";
import { askWhenOver } from "./round-ask";

/**
 * The clock of a table round (#848). Asks for the table again when the time is
 * up, and once more while an answer still has the time that ran out; a hidden
 * tab asks on its return instead (round-ask.ts). Returns how far the server's
 * clock is ahead of this browser's, in ms.
 */
export function useRoundClock({
	dataUpdatedAt,
	endsAt,
	now,
	refetch,
}: {
	dataUpdatedAt: number;
	/** When the round goes on by itself; null while no clock runs. */
	endsAt: string | null;
	/** The server's time in the last answer. */
	now: string | undefined;
	refetch: (options?: { cancelRefetch?: boolean }) => unknown;
}): number {
	const clockOffset =
		now !== undefined && dataUpdatedAt > 0
			? Date.parse(now) - dataUpdatedAt
			: 0;
	useEffect(() => {
		if (endsAt === null || dataUpdatedAt === 0) {
			return;
		}
		return askWhenOver({
			ask: refetch,
			left: () => Date.parse(endsAt) - clockOffset - Date.now(),
		});
	}, [clockOffset, dataUpdatedAt, endsAt, refetch]);
	return clockOffset;
}

/** True once the time that ends at `endsAt` is up. */
export function useTimeUp(endsAt: string | null, clockOffset: number): boolean {
	const [over, setOver] = useState<string | null>(null);
	useEffect(() => {
		if (endsAt === null) {
			return;
		}
		const left = Date.parse(endsAt) - clockOffset - Date.now();
		const timer = setTimeout(() => setOver(endsAt), Math.max(0, left));
		return () => clearTimeout(timer);
	}, [clockOffset, endsAt]);
	return endsAt !== null && over === endsAt;
}

/** Whole seconds until `endsAt`, never below 0; null while no clock runs. */
export function useSecondsLeft(
	endsAt: string | null,
	clockOffset: number
): number | null {
	const now = useNow(250);
	if (endsAt === null) {
		return null;
	}
	const left = Math.ceil((Date.parse(endsAt) - clockOffset - now) / 1000);
	return Math.max(0, left);
}
