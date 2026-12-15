// Whether the Defeat the 7 Legends hunt is on, read from its own API
// (GET /api/legends, public, no viewer). Chapter I of the update page turns
// into the hunt only while it answers `open: true` with all seven legends, so
// the page never promises a fight that is not on. Any failure (the route 404s
// while the `legendsHunt` flag is off, a network error, another shape) is
// closed, and the hall of old banners stays as it is. The read is passed in
// (lib/legends-hunt.ts passes the site's public read), so the gate is tested
// without module mocks.
import {
	LEGEND_COUNT,
	type LegendsHunt,
	legendsHuntSchema,
} from "@hype/contracts/legends-hunt";

/** The hunt's public read (apps/server routes/legends.ts). */
export const LEGENDS_HUNT_PATH = "/api/legends";

/**
 * The hunt when `get` answers it, open, with all seven legends (in slot
 * order). Null otherwise.
 */
export async function legendsHuntFrom(
	get: (path: string) => Promise<unknown>
): Promise<LegendsHunt | null> {
	try {
		const answer = legendsHuntSchema.safeParse(await get(LEGENDS_HUNT_PATH));
		if (!answer.success) {
			return null;
		}
		const hunt = answer.data;
		if (!hunt.open || hunt.legends.length !== LEGEND_COUNT) {
			return null;
		}
		return {
			...hunt,
			legends: [...hunt.legends].sort((a, b) => a.slot - b.slot),
		};
	} catch {
		return null;
	}
}
