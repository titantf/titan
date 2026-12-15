// Profile indexes that are not unique keys, kept out of core.ts (that file
// is on the file-length list and may only shrink). The unique username and
// customUrl indexes stay next to the schema in core.ts.
import type { Schema } from "mongoose";

/** Declares the lookup and sort indexes of the Profile schema. */
export function indexProfileSchema(schema: Schema): void {
	// Leaderboards sort (score desc, _id asc); the prefix serves rank counts.
	schema.index({ score: -1, _id: 1 });
	// Directory + admin search sort on (lastSeenWebAt, _id); the prefix also serves range scans.
	schema.index({ lastSeenWebAt: -1, _id: -1 });
	schema.index({ joinedAt: -1 });
	// Home "Birthdays today": only players who saved a birthday are indexed.
	schema.index(
		{ "birthday.month": 1, "birthday.day": 1 },
		{ partialFilterExpression: { "birthday.month": { $gt: 0 } } }
	);
	schema.index({ name: 1 });
	// Profile view: country rank / total (countDocuments by country and score).
	schema.index({ country: 1, score: -1, _id: 1 });
	// Dodgeball leaderboards / records (services/game/presentation-gamemodes/
	// dodgeball.ts): only ranked (non-zero) players are indexed.
	for (const field of [
		"srDodgeball",
		"speedDodgeball",
		"srDodgeballS2",
		"speedDodgeballS2",
		"shDodgeballS2",
	]) {
		schema.index(
			{ [`stats.${field}`]: -1, _id: 1 },
			{ partialFilterExpression: { [`stats.${field}`]: { $gt: 0 } } }
		);
	}
	// Titan Plus subscribers (/admin/subscribers): every status is a plusUntil
	// range sorted by (plusUntil, _id). Only the few players who ever had Titan
	// Plus carry the field, so the partial index stays small; without it each
	// list and count read the whole collection.
	schema.index(
		{ plusUntil: 1, _id: 1 },
		{ partialFilterExpression: { plusUntil: { $exists: true } } }
	);
}
