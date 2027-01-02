import { expect, test } from "bun:test";

import {
	cleanFeedPlaces,
	FEED_PLACE_DAYS,
	FEED_PLACE_SCOPES,
	isFeedPlaceScope,
} from "./feed-places";
import { feedPlacesSchema } from "./feed-places-schema";

const NOW = Date.parse("2027-01-10T12:00:00.000Z");
const daysAgo = (days: number) =>
	new Date(NOW - days * 86_400_000).toISOString();
const place = { savedAt: daysAgo(1), seen: daysAgo(2), stop: daysAgo(3) };

test("only lists in order of time have a place", () => {
	expect(isFeedPlaceScope("all")).toBe(true);
	expect(isFeedPlaceScope("foryou")).toBe(false);
	expect(isFeedPlaceScope("trending")).toBe(false);
	expect(Object.keys(feedPlacesSchema.shape).sort()).toEqual(
		[...FEED_PLACE_SCOPES].sort()
	);
});

test("what a browser kept is read with care", () => {
	expect(cleanFeedPlaces({ all: { ...place, more: 1 } }, NOW)).toEqual({
		all: place,
	});
	expect(
		cleanFeedPlaces(
			{
				all: { ...place, stop: "yesterday" },
				foryou: place,
				guild: null,
				news: { ...place, savedAt: daysAgo(FEED_PLACE_DAYS) },
				users: { ...place, seen: "2027-01-08" },
			},
			NOW
		)
	).toEqual({});
	expect(cleanFeedPlaces(null, NOW)).toEqual({});
	expect(cleanFeedPlaces("all", NOW)).toEqual({});
});
