// When the Fort Fortune page asks the server for the game again. Pure
// (bun-tested); `useRefetchAtZero` in `use-fortune-moment.ts` runs the timer.
import {
	askFarmAgainIn,
	type FarmQueryState,
} from "@/components/arcade/farm/farm-refetch";

/**
 * Seconds from the server's clock to an ISO time. Rounded up: a question just
 * before midnight still gets the old day.
 */
export const secondsUntil = (iso: string, serverTime: string): number =>
	Math.max(0, Math.ceil((Date.parse(iso) - Date.parse(serverTime)) / 1000));

/**
 * Milliseconds until the game is asked again for a countdown, or null while it
 * runs, while there is none, or while an answer is on its way. A failed
 * refresh leaves the countdown at 0, so the next one waits as on the farm.
 */
export const askFortuneAgainIn = (
	seconds: number | null,
	query: FarmQueryState
): number | null => (seconds === null ? null : askFarmAgainIn(seconds, query));

/**
 * Seconds to take off the countdowns on show. While a spin plays, the page
 * shows the game from before it, so its clocks stand still where they were.
 */
export const clockSeconds = (
	held: { elapsed: number } | null,
	elapsed: number
): number => (held ? held.elapsed : elapsed);
