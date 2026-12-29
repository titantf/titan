// Weekly playtime rewards on the site (#1206): what the Dailies card shows
// for each 10/25/50 h tier from the in-game hours.
import type { WeeklyPlaytimeTier } from "@hype/contracts/progression";

export interface TierProgress {
	/** Hours that count toward the tier, never over it. */
	hours: number;
	/** "4.2 / 10 h", or "10 / 10 h" once reached. */
	text: string;
}

const oneDecimal = (n: number) => String(Math.floor(n * 10) / 10);

/** How far the weekly hours are toward one tier. */
export function tierProgress(
	tier: Pick<WeeklyPlaytimeTier, "claimed" | "hours">,
	weeklyHours: number
): TierProgress {
	const hours = tier.claimed
		? tier.hours
		: Math.min(Math.max(weeklyHours, 0), tier.hours);
	return {
		hours,
		text: `${oneDecimal(hours)} / ${tier.hours} h`,
	};
}

/** One item of a tier as a line: "2x Supply Drop Fragment". */
export const itemLine = (item: { name: string; qty: number }): string =>
	item.qty > 1 ? `${item.qty}x ${item.name}` : item.name;
