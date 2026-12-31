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
	// World map "last 24 h" (services/stats/worldmap.ts) is an $or of
	// lastSeenWebAt and lastPlayedAt; Mongo only uses indexes for an $or when
	// every branch has one, so without this it read the whole collection
	// (17 s on 9 Dec, titan#475).
	schema.index({ lastPlayedAt: -1 });
	// Home "Birthdays today": only players who saved a birthday are indexed.
	schema.index(
		{ "birthday.month": 1, "birthday.day": 1 },
		{ partialFilterExpression: { "birthday.month": { $gt: 0 } } }
	);
	schema.index({ name: 1 });
	// The @ picker and player search (#770): "starts with" on the name, case
	// and accents ignored ("jose" finds "José"). Queries use the same collation.
	schema.index(
		{ name: 1 },
		{ collation: { locale: "en", strength: 1 }, name: "name_folded" }
	);
	// The staff player search is an $or of name and username ranges, without a
	// collation. The unique username index has one, so it can't serve that
	// branch, and one branch without an index made every staff search read all
	// players (6 s on 23 Dec, titan#1126).
	schema.index(
		{ username: 1 },
		{
			name: "username_typed",
			partialFilterExpression: { username: { $gt: "" } },
		}
	);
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
	// A removed picture upload takes back the "My loadout" avatar that wears
	// it (#434, services/core/avatar-choice.ts forgetRemovedAvatar): only those
	// few profiles are indexed, so each removal reads one entry, not them all.
	// One that moves wears a second upload, its sheet: an $or needs both.
	schema.index(
		{ "avatarChoice.upload": 1 },
		{ partialFilterExpression: { "avatarChoice.kind": "loadout" } }
	);
	schema.index(
		{ "avatarChoice.motion.upload": 1 },
		{ partialFilterExpression: { "avatarChoice.kind": "loadout" } }
	);
	// An item's owners (services/item-catalog/owners.ts): which of its holders,
	// 5,000 at a time, hide their profile or inventory. The unique userId index
	// finds them but opens each profile to see the two switches (281 slow reads
	// in 10 hours, 4,899 profiles each, titan#1459); this one answers alone.
	schema.index({
		userId: 1,
		"settings.privateInventory": 1,
		"settings.privateProfile": 1,
	});
	// The hourly Richest board takes the players with the most credits
	// (services/stats/richest-leaderboard.ts). Without this it read and sorted
	// all 474,000 profiles for 500 of them (1.3 s each time, titan#4874).
	schema.index(
		{ credits: -1, _id: 1 },
		{ partialFilterExpression: { credits: { $gt: 0 } } }
	);
	// The hourly avatar job looks for the few profiles without a picture
	// (services/admin/avatars.ts), also those that never had the field: a
	// partial index can't hold the last, so this one has every profile.
	schema.index({ avatar: 1 });
}
