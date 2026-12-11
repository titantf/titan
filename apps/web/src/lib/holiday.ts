/**
 * The Christmas look: when it is on, and the preview override.
 *
 * The live switch is Engineering's: it sets `data-season="christmas"` on
 * <html> during the holidays (with the user's own on/off setting). This file
 * only answers "is it the holidays?" for a date, and reads the `?holiday=1` /
 * `?holiday=0` preview override that design previews use to show the look
 * before 1 December. Pure apart from the optional storage you pass in.
 */

/** The value of `data-season` on <html> while the Christmas look is on. */
export const HOLIDAY_SEASON = "christmas";
/** Alias attribute some styles also accept: `data-holiday="xmas"`. */
export const HOLIDAY_ALIAS = "xmas";
/** sessionStorage key that keeps a preview override for the rest of the visit. */
export const HOLIDAY_OVERRIDE_KEY = "hype:holiday-preview";

/** 1 December to 6 January (Twelfth Night), UTC, both days included. */
export function holidayActive(now: Date): boolean {
	const time = now.getTime();
	if (Number.isNaN(time)) {
		return false;
	}
	const month = now.getUTCMonth();
	const day = now.getUTCDate();
	return month === 11 || (month === 0 && day <= 6);
}

const ON = new Set(["1", "true", "on", "yes", "xmas", "christmas"]);
const OFF = new Set(["0", "false", "off", "no"]);

/** One override value: true (force on), false (force off) or null (no say). */
export function parseHolidayValue(
	value: string | null | undefined
): boolean | null {
	if (value === null || value === undefined) {
		return null;
	}
	const v = value.trim().toLowerCase();
	if (ON.has(v)) {
		return true;
	}
	if (OFF.has(v)) {
		return false;
	}
	return null;
}

/** The `holiday` query parameter of a search string (`?holiday=1`) or params. */
export function parseHolidayOverride(
	search: string | URLSearchParams | null | undefined
): boolean | null {
	if (!search) {
		return null;
	}
	const params =
		typeof search === "string" ? new URLSearchParams(search) : search;
	return parseHolidayValue(params.get("holiday"));
}

type OverrideStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * The override for this visit. A `holiday` parameter in the URL wins and is
 * remembered in `store` (sessionStorage) so it sticks while you click around;
 * `?holiday=auto` (or any unknown value) clears it. Storage errors (private
 * mode, blocked storage) are ignored.
 */
export function readHolidayOverride(
	search: string | URLSearchParams | null | undefined,
	store?: OverrideStore | null
): boolean | null {
	const params =
		typeof search === "string" ? new URLSearchParams(search) : (search ?? null);
	const hasParam = params?.has("holiday") ?? false;
	const fromUrl = hasParam ? parseHolidayValue(params?.get("holiday")) : null;
	try {
		if (hasParam) {
			if (fromUrl === null) {
				store?.removeItem(HOLIDAY_OVERRIDE_KEY);
			} else {
				store?.setItem(HOLIDAY_OVERRIDE_KEY, fromUrl ? "1" : "0");
			}
			return fromUrl;
		}
		return parseHolidayValue(store?.getItem(HOLIDAY_OVERRIDE_KEY));
	} catch {
		return fromUrl;
	}
}

/** Whether the Christmas look should show: the override if any, else the date. */
export function resolveHoliday(now: Date, override: boolean | null): boolean {
	return override ?? holidayActive(now);
}
