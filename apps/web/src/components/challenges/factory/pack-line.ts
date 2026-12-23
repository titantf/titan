import { type DateInput, formatUtcDateTime } from "@/lib/utc";

import type { FactoryOptions } from "../types";

type Pack = Pick<
	FactoryOptions["sets"][number],
	"expiresAt" | "unlockAt" | "uses" | "usesRemaining"
>;

/**
 * The line under a pack name: "Unlocks … · expires … · 3/10 uses left". A date
 * the pack does not have (imported packs without an unlock date) is left out.
 * The server renders this line, so dates are UTC until the page passes
 * `formatViewerDateTime` after hydration.
 */
export function packLine(
	pack: Pack,
	dateTime: (value: DateInput) => string = formatUtcDateTime
): string {
	const unlocks = dateTime(pack.unlockAt);
	const expires = dateTime(pack.expiresAt);
	const parts = [
		unlocks ? `Unlocks ${unlocks}` : "",
		expires ? `expires ${expires}` : "",
		pack.uses > 0 ? `${pack.usesRemaining}/${pack.uses} uses left` : "",
	].filter(Boolean);
	const line = parts.join(" · ");
	return line.charAt(0).toUpperCase() + line.slice(1);
}
