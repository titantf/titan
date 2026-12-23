// Schema factories of the MvM stats datasets.
//
// Novus MvM ("novus_*" tables, used by novus/games.php) and classic MvM
// (un-prefixed `author|map|mission|missions|player|pool|tour|wave` tables, the
// older schema used by novus/maps|missions|authors|top|history) share the same
// shapes, but live in separate collections because their legacy ids overlap.
// Each factory takes the collection and the model names it references.
// Class and difficulty codes: see ./mvm-codes.
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../../lib/legacy";

const { ObjectId } = Schema.Types;

/**
 * Compound index spec with an explicit key order (object-literal keys get
 * alphabetised by the linter, but index key order is semantic).
 */
export const ordered = (...keys: [string, 1 | -1][]): Record<string, 1 | -1> =>
	Object.fromEntries(keys);

/** Model names a wave or completion row references. */
interface PlayRefs {
	mission: string;
	session: string;
	tour: string;
}

/** `tour` / `novus_tour`: division (1 No Mods, 2 Headshots, 3 x10 Weapons). */
export function tourSchema(collection: string) {
	const schema = new Schema(
		{
			...legacyField, // id
			name: { default: "", type: String }, // name
			type: { default: "", type: String }, // type (division label)
		},
		{ collection, timestamps: true }
	);
	schema.plugin(legacyPlugin);
	return schema;
}

/** `player` / `novus_player`: MvM ranking (points). */
export function playerSchema(collection: string) {
	const schema = new Schema(
		{
			...legacyField, // id
			name: { default: "", type: String }, // name
			points: { default: 0, type: Number }, // points
			steamId: { required: true, type: String }, // steamid (SteamID64)
		},
		{ collection, timestamps: true }
	);
	schema.plugin(legacyPlugin);
	schema.index({ steamId: 1 });
	schema.index(ordered(["points", -1], ["_id", 1]));
	return schema;
}

/** `author` / `novus_author`: mission author (display name of a player). */
export function authorSchema(collection: string, playerModel: string) {
	const schema = new Schema(
		{
			...legacyField, // id
			name: { default: "", type: String }, // author.name (falls back to the player's name)
			// author.player → player.id. novus_author has no player column: legacy
			// joined novus_author.id = novus_player.id, so the importer resolves the
			// player with the same legacy id.
			playerId: { ref: playerModel, type: ObjectId },
		},
		{ collection, timestamps: true }
	);
	schema.plugin(legacyPlugin);
	return schema;
}

/** `map` / `novus_map`. */
export function mapSchema(collection: string, authorModel: string) {
	const schema = new Schema(
		{
			...legacyField, // id
			authorId: { ref: authorModel, type: ObjectId }, // author (classic only)
			name: { required: true, trim: true, type: String }, // name
		},
		{ collection, timestamps: true }
	);
	schema.plugin(legacyPlugin);
	schema.index({ name: 1 });
	return schema;
}

/** `missions` / `novus_missions`: mission catalogue (popfiles). */
export function missionSchema(
	collection: string,
	mapModel: string,
	authorModel: string
) {
	const schema = new Schema(
		{
			...legacyField, // id
			authorId: { ref: authorModel, type: ObjectId }, // author
			difficulty: { default: 1, max: 5, min: 0, type: Number }, // difficulty (MVM_DIFFICULTIES)
			mapId: { ref: mapModel, type: ObjectId }, // map
			name: { default: "", type: String }, // name (classic only, the fallback lookup key)
			popfile: { default: "", type: String }, // popfile suffix ('' = default mission)
			title: { default: "", type: String }, // mission (display name)
			waves: { default: 0, type: Number }, // waves
		},
		{ collection, timestamps: true }
	);
	schema.plugin(legacyPlugin);
	schema.index({ mapId: 1, waves: 1 });
	schema.index({ name: 1 });
	return schema;
}

/**
 * What a time is compared within (#1443, Novus only): the mission by name (the
 * catalogue only has the stock ones), the team size and x1000. `unranked` is ""
 * for a ranked time, else the reason; rows from before the rules have no value.
 */
const timeFields = {
	map: { type: String },
	popfile: { type: String },
	teamSize: { type: Number },
	unranked: { type: String },
	x1000: { type: Boolean },
};

/** Per-player per-wave stats (`wave` / `novus_wave`). */
export function waveSchema(collection: string, refs: PlayRefs) {
	const schema = new Schema(
		{
			...legacyField, // id (novus_wave only; classic `wave` has no PK)
			...timeFields,
			assists: { default: 0, type: Number },
			canteens: { default: 0, type: Number },
			cash: { default: 0, type: Number },
			class: { default: 0, max: 9, min: 0, type: Number }, // MVM_CLASSES
			damage: { default: 0, type: Number },
			deaths: { default: 0, type: Number },
			endTick: { default: 0, type: Number }, // endtick
			giantDamage: { default: 0, type: Number }, // giant_damage
			giantKills: { default: 0, type: Number }, // giant_kills
			kills: { default: 0, type: Number },
			missionId: { ref: refs.mission, type: ObjectId }, // mission
			playedAt: { required: true, type: Date }, // date (unix → Date)
			score: { default: 0, type: Number },
			sessionId: { ref: refs.session, type: ObjectId }, // session → novus_session.id (novus only)
			sessionNumber: { type: Number }, // session (classic: its game-session table is not in the dump)
			startTick: { default: 0, type: Number }, // starttick
			steamId: { required: true, type: String }, // steamid (SteamID64)
			success: { default: false, type: Boolean }, // status (0 failed / 1 success)
			tankDamage: { default: 0, type: Number }, // tank_damage
			time: { default: 0, type: Number }, // time (seconds, wave duration)
			tourId: { ref: refs.tour, type: ObjectId }, // tour
			wave: { default: 0, type: Number }, // wave number
		},
		{ collection, timestamps: true }
	);
	schema.plugin(legacyPlugin);
	schema.index({ sessionId: 1, wave: 1 }, { sparse: true });
	schema.index({ sessionNumber: 1 }, { sparse: true });
	schema.index(ordered(["steamId", 1], ["playedAt", -1]));
	schema.index({ steamId: 1, success: 1 });
	schema.index({ missionId: 1, time: 1 });
	// Latest waves of a mission (or its siblings): sort { playedAt: -1 }.
	schema.index({ missionId: 1, playedAt: -1 });
	return schema;
}

/** Mission completion rows (`mission` / `novus_mission`). */
export function completionSchema(collection: string, refs: PlayRefs) {
	const schema = new Schema(
		{
			...legacyField,
			...timeFields,
			bonusXp: { type: Number }, // XP paid for the rating, boosts included (novus only, #1483)
			class: { default: 0, type: Number }, // class (classic only)
			completedAt: { required: true, type: Date }, // date
			creditGrade: { type: String }, // "A+", "A", "B" … "F" for the team's credits (novus only)
			creditsAcquired: { type: Number }, // robots' credits the team picked up (novus only)
			creditsDropped: { type: Number }, // credits the robots dropped (novus only)
			fightTime: { type: Number }, // seconds in won waves only (novus only)
			missionId: { ref: refs.mission, type: ObjectId }, // mission (classic only)
			sessionId: { ref: refs.session, type: ObjectId }, // session → novus_session.id (novus only)
			sessionNumber: { type: Number }, // session (classic)
			stars: { max: 5, min: 1, type: Number }, // stars for the time (novus only, #1483)
			steamId: { required: true, type: String }, // steamid (SteamID64)
			time: { required: true, type: Number }, // time (seconds)
			tourId: { ref: refs.tour, type: ObjectId }, // tour (classic only)
			waves: { type: Number }, // waves of the mission (novus only)
			wavesPlayed: { type: Number }, // the run's won waves this player was in (novus only)
		},
		{ collection, timestamps: true }
	);
	schema.plugin(legacyPlugin);
	schema.index({ sessionId: 1, steamId: 1 }, { sparse: true });
	schema.index({ sessionNumber: 1 }, { sparse: true });
	schema.index({ steamId: 1 });
	schema.index({ missionId: 1, time: 1 });
	return schema;
}
