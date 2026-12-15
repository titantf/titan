// The flair rewards of Defeat the 7 Legends (./legends-hunt), zod free so the
// flair catalogue can name them. The banners carry the slot's numeral, never
// a player's name: who each legend is lives in the API's data only.

/** Event name on the reward items ("Earned in Defeat the 7 Legends"). */
export const LEGENDS_HUNT_EVENT = "Defeat the 7 Legends";

/** Banner of legend slot 1 to 7, given to everyone who hit it before it fell. */
export const LEGEND_BANNER_IDS = [
	"banner-legend-1",
	"banner-legend-2",
	"banner-legend-3",
	"banner-legend-4",
	"banner-legend-5",
	"banner-legend-6",
	"banner-legend-7",
] as const;

/** The Return of the Legends crest, for helping beat all seven. */
export const LEGEND_CREST_BANNER_ID = "banner-legend-crest";

/** Banner id of a slot (1 to 7). */
export const legendBannerId = (slot: number): string =>
	LEGEND_BANNER_IDS[slot - 1] ?? LEGEND_BANNER_IDS[0];
