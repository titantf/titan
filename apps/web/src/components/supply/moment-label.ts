"use client";

import { useHydrated } from "@/hooks/use-hydrated";
import { useViewerZone } from "@/hooks/use-viewer-zone";
import { formatDateTimeZoned } from "@/lib/format";
import { zonedFormat } from "@/lib/zone";

import { dayLabel, utcLabel } from "./format";

const DAY = zonedFormat("en-US", {
	day: "numeric",
	month: "short",
	weekday: "short",
});

export interface MomentLabels {
	/** "Thu, Mar 4": the day of `iso` in the player's zone. */
	day: (iso: string) => string;
	/** "Mar 4, 2027, 8:00 PM SGT": the moment in the player's zone. */
	moment: (iso: string) => string;
}

const UTC_LABELS: MomentLabels = { day: dayLabel, moment: utcLabel };
const ZONED_LABELS: MomentLabels = {
	day: (iso) => DAY.format(new Date(iso)),
	moment: formatDateTimeZoned,
};

/**
 * Store moments for players in their own time zone (#960). The server render
 * and hydration print UTC ("Mar 4, 2027, 12:00 UTC"), so the markup matches;
 * the player's zone follows once the page runs, and again when they change it.
 */
export function useMomentLabels(): MomentLabels {
	const hydrated = useHydrated();
	// Draw again when the account's zone changes in Settings.
	useViewerZone();
	return hydrated ? ZONED_LABELS : UTC_LABELS;
}
