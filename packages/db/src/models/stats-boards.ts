// Work package: stats (regional leaderboards)
//
// Indexes the region and country boards add to the core `Profile`. They are
// declared here because ./core.ts is at its line budget; the Profile schema is
// the same object, so `createIndexes` / `db:sync-indexes` build them with the
// rest. Run `bun run db:sync-indexes` on deploy.
//
// The overall, casino and "my rank" queries of a region or country need no new
// index: they filter `country: { $in: [...] }` on core's
// {country: 1, score: -1, _id: 1}.
import { ProfileModel } from "./core";

/**
 * Dodgeball League of one region or country: `country: { $in }` plus the
 * rating sort. Without it the board would read every ranked dodgeball player
 * of the world (the {stats.srDodgeball, _id} index) and drop the others.
 * Partial like the global one: only ranked (non-zero) players are indexed.
 * Key order matters: country, rating (desc), _id.
 */
export const PROFILE_COUNTRY_DODGEBALL_INDEX: Record<string, 1 | -1> =
	Object.fromEntries([
		["country", 1],
		["stats.srDodgeball", -1],
		["_id", 1],
	]);

const wanted = JSON.stringify(PROFILE_COUNTRY_DODGEBALL_INDEX);
// Declared once: under HMR this module runs again against the same schema.
if (
	!ProfileModel.schema.indexes().some(([key]) => JSON.stringify(key) === wanted)
) {
	ProfileModel.schema.index(PROFILE_COUNTRY_DODGEBALL_INDEX, {
		partialFilterExpression: { "stats.srDodgeball": { $gt: 0 } },
	});
}
