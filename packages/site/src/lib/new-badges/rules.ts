// When something is new, and to whom: the same for the website's marks
// (apps/web/src/lib/new-badges/registry.ts) and Titan Desktop's
// (apps/desktop/src/lib/setting-dates.ts). Free of dates and of React. The rule
// is in @hype/contracts/new-marks, for the settings menu in game too.

import { isNewSince, settingMarkId } from "@hype/contracts/new-marks";

/**
 * Whether what went live on the day `since` (UTC) is new at `now` for a viewer
 * who is here since `start`.
 */
export const isNewAt = (since: string, start: number, now: number): boolean =>
	isNewSince(since, start, now);

/**
 * The id a settings row's mark is saved under, from the id of the row's
 * element. The launcher uses it for the rows it shares with the website, so
 * one that was seen in either place is seen in both.
 */
export const rowId = (anchor: string): string =>
	settingMarkId(anchor.replace("setting-", ""));
