// "Continue where you left off" in the feed (#6991): how far a player read
// each list that is in order of time. One shape for the server and the site.
//
// No imports: the first load of the site reads this file (zod-free.test.ts).
// The zod checks are in ./feed-places-schema.

/** The lists with a place: a ranked one has another order every time. */
export const FEED_PLACE_SCOPES = [
	"all",
	"following",
	"users",
	"news",
	"guild",
] as const;
export type FeedPlaceScope = (typeof FEED_PLACE_SCOPES)[number];

/** A post is kept as its time in the list: a repost's own, when it was made. */
export interface FeedPlace {
	/** When the place was kept. The later one of two devices counts. */
	savedAt: string;
	/** The newest post the player has seen. */
	seen: string;
	/** Where they stopped reading. */
	stop: string;
}
export type FeedPlaces = Partial<Record<FeedPlaceScope, FeedPlace>>;

export const FEED_PLACES_PATH = "/api/social/feed/places";
/** An older place leads to nothing anyone remembers. */
export const FEED_PLACE_DAYS = 30;
const KEEP_MS = FEED_PLACE_DAYS * 86_400_000;

export const isFeedPlaceScope = (scope: string): scope is FeedPlaceScope =>
	(FEED_PLACE_SCOPES as readonly string[]).includes(scope);

/** Is a place that was saved at this time still kept? */
export const isFeedPlaceKept = (savedAt: string, now: number): boolean =>
	now - Date.parse(savedAt) < KEEP_MS;

/** A time as `toISOString` writes it: as text, those sort by age. */
const isTime = (value: unknown): value is string =>
	typeof value === "string" &&
	Number.isFinite(Date.parse(value)) &&
	new Date(value).toISOString() === value;

/** The places in what a browser had stored; anything else is left out. */
export function cleanFeedPlaces(value: unknown, now: number): FeedPlaces {
	const places: FeedPlaces = {};
	const stored = (value ?? {}) as Partial<
		Record<string, Partial<Record<keyof FeedPlace, unknown>> | null>
	>;
	for (const scope of FEED_PLACE_SCOPES) {
		const { savedAt, seen, stop } = stored[scope] ?? {};
		if (
			isTime(savedAt) &&
			isTime(seen) &&
			isTime(stop) &&
			isFeedPlaceKept(savedAt, now)
		) {
			places[scope] = { savedAt, seen, stop };
		}
	}
	return places;
}
