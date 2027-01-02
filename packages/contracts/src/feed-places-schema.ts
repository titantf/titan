// The zod checks of the feed's kept places (./feed-places), for the API.
// Clients import ./feed-places alone, so zod stays out of their first load.
import { z } from "zod";

const time = z.iso.datetime();
const place = z
	.strictObject({ savedAt: time, seen: time, stop: time })
	.optional();

/** One place per list. */
export const feedPlacesSchema = z.strictObject({
	all: place,
	following: place,
	guild: place,
	news: place,
	users: place,
});
