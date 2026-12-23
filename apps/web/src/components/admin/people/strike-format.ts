// Words and choices of the strikes panel on a player's staff page (#221).
// React-free, unit-tested in strike-format.test.ts.
import {
	STRIKE_SOURCE_TEXT,
	type Strike,
	type StrikesResponse,
	strikeCountText,
} from "@hype/contracts/strikes";

import type { Tone } from "@/components/admin/kit/status-pill";

const DAY = 24 * 60;

/** Bans a warning strike may carry, in minutes ("0" is no ban). */
export const STRIKE_BAN_LENGTHS = [
	{ label: "No ban, warning only", value: "0" },
	{ label: "1 hour", value: "60" },
	{ label: "1 day", value: String(DAY) },
	{ label: "3 days", value: String(3 * DAY) },
	{ label: "7 days", value: String(7 * DAY) },
	{ label: "30 days", value: String(30 * DAY) },
] as const;
export type StrikeBanLength = (typeof STRIKE_BAN_LENGTHS)[number]["value"];

/** Where a strike came from: the server's name, "Website" or "False ban". */
export const strikeOrigin = (
	strike: Pick<Strike, "serverName" | "source">
): string => strike.serverName || STRIKE_SOURCE_TEXT[strike.source];

/** The count in the panel's title. */
export function strikesPill(
	strikes: Pick<StrikesResponse, "active" | "limit">
): { label: string; tone: Tone } {
	if (strikes.active === 0) {
		return { label: "No strikes", tone: "good" };
	}
	return {
		label: strikeCountText(strikes.active, strikes.limit),
		tone: strikes.active >= strikes.limit ? "bad" : "wait",
	};
}

/** How one strike stands: counts, taken back, or what it did at the limit. */
export function strikeState(
	strike: Pick<Strike, "autoBanned" | "confirm" | "removedAt">
): { label: string; tone: Tone } {
	if (strike.removedAt) {
		return { label: "Taken back", tone: "neutral" };
	}
	if (strike.confirm === "waiting") {
		return { label: "Permanent ban waits", tone: "wait" };
	}
	if (strike.confirm === "declined") {
		return { label: "Permanent ban declined", tone: "neutral" };
	}
	if (strike.autoBanned || strike.confirm === "confirmed") {
		return { label: "Banned for good", tone: "bad" };
	}
	return { label: "Counts", tone: "wait" };
}
