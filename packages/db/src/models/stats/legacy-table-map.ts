// Legacy MySQL table → stats collection map (read by @hype/migrate): both MvM
// datasets (classic un-prefixed tables and `novus_*`) and the summer challenge.
import type { LegacyTableEntry } from "../../lib/legacy-table-map";

const STEAMID_NOTE =
	"steamid columns hold SteamID64 strings (MvM plugin) — normalise with toSteamId64 anyway.";
const DATE_NOTE = "Unix-second INT dates → Date.";

const tourFields = { id: "legacyId", name: "name", type: "type" };
const playerFields = {
	id: "legacyId",
	name: "name",
	points: "points",
	steamid: "steamId",
};
const missionFields = {
	author: "authorId",
	difficulty: "difficulty",
	id: "legacyId",
	map: "mapId",
	mission: "title",
	popfile: "popfile",
	waves: "waves",
};
const waveFields = {
	assists: "assists",
	canteens: "canteens",
	cash: "cash",
	class: "class",
	damage: "damage",
	date: "playedAt",
	deaths: "deaths",
	endtick: "endTick",
	giant_damage: "giantDamage",
	giant_kills: "giantKills",
	kills: "kills",
	mission: "missionId",
	score: "score",
	starttick: "startTick",
	status: "success", // tinyint → Boolean
	steamid: "steamId",
	tank_damage: "tankDamage",
	time: "time",
	tour: "tourId",
	wave: "wave",
};

export const statsLegacyTableMap: Record<string, LegacyTableEntry> = {
	author: {
		collection: "mvm_authors",
		fields: { id: "legacyId", name: "name", player: "playerId" },
		model: "MvmAuthor",
		notes: "Empty name → copy the referenced player's name.",
		refs: { player: "MvmPlayer" },
	},
	map: {
		collection: "mvm_maps",
		fields: { author: "authorId", id: "legacyId", name: "name" },
		model: "MvmMap",
		refs: { author: "MvmAuthor" },
	},
	mission: {
		collection: "mvm_mission_completions",
		fields: {
			class: "class",
			date: "completedAt",
			mission: "missionId",
			// The classic game `session` table is not in the dump (its name clashes
			// with the auth `session` table) → keep the raw number.
			session: "sessionNumber",
			steamid: "steamId",
			time: "time",
			tour: "tourId",
		},
		model: "MvmMissionCompletion",
		notes: `${STEAMID_NOTE} ${DATE_NOTE} No PK (no legacyId).`,
		refs: { mission: "MvmMission", tour: "MvmTour" },
	},
	missions: {
		collection: "mvm_missions",
		fields: { ...missionFields, name: "name" },
		model: "MvmMission",
		refs: { author: "MvmAuthor", map: "MvmMap" },
	},
	novus_author: {
		collection: "novus_authors",
		fields: { id: "legacyId" },
		model: "NovusAuthor",
		notes:
			"Only an id: set playerId (and name) from the novus_player with the same legacy id (legacy joined A.id = P.id).",
		refs: {},
	},
	novus_map: {
		collection: "novus_maps",
		fields: { id: "legacyId", name: "name" },
		model: "NovusMap",
		refs: {},
	},
	novus_mission: {
		collection: "novus_mission_completions",
		fields: {
			date: "completedAt",
			session: "sessionId",
			steamid: "steamId",
			time: "time",
		},
		model: "NovusMissionCompletion",
		notes: `${STEAMID_NOTE} ${DATE_NOTE} No PK (no legacyId).`,
		refs: { session: "NovusSession" },
	},
	novus_missions: {
		collection: "novus_missions",
		fields: missionFields,
		model: "NovusMission",
		refs: { author: "NovusAuthor", map: "NovusMap" },
	},
	novus_player: {
		collection: "novus_players",
		fields: playerFields,
		model: "NovusPlayer",
		notes: STEAMID_NOTE,
		refs: {},
	},
	novus_session: {
		collection: "novus_sessions",
		fields: {
			date: "playedAt",
			id: "legacyId",
			session: "code",
			tour: "tourId",
		},
		model: "NovusSession",
		notes: DATE_NOTE,
		refs: { tour: "NovusTour" },
	},
	novus_tour: {
		collection: "novus_tours",
		fields: tourFields,
		model: "NovusTour",
		refs: {},
	},
	novus_wave: {
		collection: "novus_waves",
		fields: { ...waveFields, id: "legacyId", session: "sessionId" },
		model: "NovusWave",
		notes: `${STEAMID_NOTE} ${DATE_NOTE}`,
		refs: {
			mission: "NovusMission",
			session: "NovusSession",
			tour: "NovusTour",
		},
	},
	player: {
		collection: "mvm_players",
		fields: playerFields,
		model: "MvmPlayer",
		notes: STEAMID_NOTE,
		refs: {},
	},
	pool: {
		collection: "mvm_pool",
		fields: {
			author: "authorId",
			difficulty: "difficulty",
			id: "legacyId",
			map: "mapName",
			mission: "title",
			popfile: "popfile",
			waves: "waves",
		},
		model: "MvmPool",
		refs: { author: "MvmAuthor" },
	},
	summerchallenge: {
		collection: "summer_challenges",
		fields: { total: "total" },
		model: "SummerChallenge",
		notes: 'Single row → one document with key "2017".',
		refs: {},
	},
	tour: {
		collection: "mvm_tours",
		fields: tourFields,
		model: "MvmTour",
		refs: {},
	},
	wave: {
		collection: "mvm_waves",
		fields: { ...waveFields, session: "sessionNumber" },
		model: "MvmWave",
		notes: `${STEAMID_NOTE} ${DATE_NOTE} No PK (no legacyId). session → raw number (see mission.session).`,
		refs: { mission: "MvmMission", tour: "MvmTour" },
	},
};
