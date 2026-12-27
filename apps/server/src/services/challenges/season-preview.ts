// A season pack shows a week before it opens (#1684), so the Contracts page,
// the in-game menu and the launcher can count down to it. Any other campaign
// stays a surprise until it opens.
import { PET_WEEK } from "./pet-week-pack";
import { SEASON_PACKS } from "./season-pack";

/** How long before its start a season pack shows. */
export const PREVIEW_MS = 7 * 86_400_000;

/** Pet Week too (#2950): the events page links to it before it opens. */
export const SEASON_KEYS = [...SEASON_PACKS, PET_WEEK].map((pack) => pack.key);

/** Query for the campaigns to show now: open ones and season packs to come. */
export const shownNow = (now: Date) => ({
	$or: [
		{ unlockAt: { $lte: now } },
		{
			seasonKey: { $in: SEASON_KEYS },
			unlockAt: { $lte: new Date(now.getTime() + PREVIEW_MS) },
		},
	],
});

/** Is it a season pack that opens within the week? */
export function opensSoon(
	set: { seasonKey?: string | null; unlockAt?: Date | null },
	now: Date
): boolean {
	const wait = (set.unlockAt?.getTime() ?? 0) - now.getTime();
	return (
		SEASON_KEYS.includes(set.seasonKey ?? "") && wait > 0 && wait <= PREVIEW_MS
	);
}
