// Domain contract: maps, owned by the maps domain (map database, /maps on
// the website, docs/game/api/maps.md).
//
// The stats a server reports per map (who played which class on which team
// for how long, round ends, kills with positions, objectives), the BSP a
// server loaded, and the player rating (1 to 5 stars, one per player and
// map, only after MAP_RATING_MIN_MINUTES of recorded play on that map).
// Only official servers' reports are counted: community and dev tokens can
// open a session for anyone, so their events are accepted and ignored
// (`counted: false`). Bots never appear: the plugin leaves them out of every
// list and sends no kill row in which a bot killed or died.
//
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { cleanString, SteamId64 } from "../common";
import { defineEvent } from "../registry";
import { TemplateRef } from "./template-ref";

/** Domain key. */
export const mapsDomain = "maps" as const;

/* --------------------------------- limits ---------------------------------- */

/** Minutes on a map (summed across visits) before a player may rate it. */
export const MAP_RATING_MIN_MINUTES = 20;
export const MAP_RATING_MIN_SECONDS = MAP_RATING_MIN_MINUTES * 60;
/** Fewest human players in a round for it to set a round record. */
export const MAP_RECORD_MIN_HUMANS = 6;
/** Shortest round that counts as a fastest-round record (seconds). */
export const MAP_RECORD_MIN_ROUND_SECONDS = 30;
/** Most seconds one `maps.playtime` event may carry (the plugin flushes more often). */
export const MAP_PLAYTIME_MAX_SECONDS = 3600;
/** Kill rows per `maps.kills` event (keeps the payload under 8 KB). */
export const MAP_KILLS_PER_EVENT = 32;
/** Players per `maps.round.end` event. */
export const MAP_ROUND_PLAYERS_MAX = 64;
/** Heatmap points kept per map and calendar month (UTC), across kinds. */
export const MAP_HEAT_POINTS_PER_MONTH = 5000;

/** Characters kept of one `!feedback` message. */
export const MAP_FEEDBACK_MAX = 250;
/** Seconds between two `!feedback` messages of one player. */
export const MAP_FEEDBACK_GAP_SECONDS = 120;
/** Most `!feedback` messages of one player in 24 hours. */
export const MAP_FEEDBACK_PER_DAY = 10;
export const MAP_FEEDBACK_OUTCOMES = ["stored", "wait", "not-counted"] as const;
export type MapFeedbackOutcome = (typeof MAP_FEEDBACK_OUTCOMES)[number];

/** Source world coordinates, rounded to whole units by the plugin. */
export const MAP_COORD_MAX = 32_768;

/**
 * TF2 class by `TFClassType` index (1 to 9), as the plugin reads it from
 * `TF2_GetPlayerClass`. Index 0 (unknown) is never sent.
 */
export const TF_CLASS_BY_INDEX = [
	"scout",
	"sniper",
	"soldier",
	"demoman",
	"medic",
	"heavy",
	"pyro",
	"spy",
	"engineer",
] as const;
export type TfClassName = (typeof TF_CLASS_BY_INDEX)[number];

/** `TFClassType` index (1 scout ... 9 engineer) to its name. */
export function tfClassName(index: number): TfClassName | null {
	return TF_CLASS_BY_INDEX[index - 1] ?? null;
}

/* --------------------------------- shapes ---------------------------------- */

/**
 * BSP name as `GetMapDisplayName` gives it (Workshop maps without the
 * `workshop/` folder and `.ugc` suffix). The key of every map route.
 */
export const MapName = z
	.string()
	.regex(/^[A-Za-z0-9_.-]{1,128}$/, "Invalid map name");

/** TF2 team index of a player who plays: 2 RED, 3 BLU. */
export const MapTeam = z.union([z.literal(2), z.literal(3)]);
export type MapTeam = z.infer<typeof MapTeam>;

/** `TFClassType` index, 1 (scout) to 9 (engineer). */
export const MapClassIndex = z.number().int().min(1).max(9);

/** TF2 item numbers stay far below this. */
const MAX_DEFINDEX = 1_000_000;

const Coord = z.number().int().min(-MAP_COORD_MAX).max(MAP_COORD_MAX);

/** One player at the moment of a kill: who, which class and team, where (x, y). */
export const MapKillSide = z.object({
	class: MapClassIndex,
	steamId: SteamId64,
	team: MapTeam,
	x: Coord,
	y: Coord,
});

export const MapKillRow = z.object({
	/** Human who got the assist, null when none (or a bot). */
	assister: SteamId64.nullable().default(null),
	/** Null for a suicide or a world death (fall, hazard); else a human. */
	killer: MapKillSide.nullable(),
	/** Item number of the killer's weapon when it is a Strange one of their TF2 loadout (#1886). */
	strangeWeapon: z.number().int().min(0).max(MAX_DEFINDEX).optional(),
	victim: MapKillSide,
});
export type MapKillRow = z.infer<typeof MapKillRow>;

export const MapPlaytimeSlice = z.object({
	class: MapClassIndex,
	seconds: z.number().int().min(1).max(MAP_PLAYTIME_MAX_SECONDS),
	team: MapTeam,
});

export const MapRoundPlayer = z.object({
	/** Most kills the player made in one life during the round. */
	bestLife: z.number().int().min(0).max(1000).default(0),
	steamId: SteamId64,
	team: MapTeam,
});

/**
 * How long one player really played a round, for the win runs of
 * titantf/titan#213. Seconds the player was away or the server played for them
 * are left out.
 */
export const MapRoundPlayed = z.object({
	/** Gone, away, played for by the server or on another team when the round ended. */
	left: z.boolean().default(false),
	/** Seconds on `team`. */
	seconds: z.number().int().min(0).max(86_400),
	steamId: SteamId64,
	/** The team they played longest on. */
	team: MapTeam,
});

export const MAP_ROUND_WINNERS = ["red", "blu", "stalemate"] as const;
export const MAP_OBJECTIVE_KINDS = ["point", "flag", "payload"] as const;
export const MAP_PROMPT_CHOICES = ["ask", "later", "never"] as const;
export type MapPromptChoice = (typeof MAP_PROMPT_CHOICES)[number];

/** Why a rating was or was not stored. */
export const MAP_RATE_OUTCOMES = ["rated", "too-early", "not-counted"] as const;

/* --------------------------------- events ---------------------------------- */

export const mapsLoaded = defineEvent({
	class: "progress",
	description:
		"The server loaded a map (`OnMapStart`). Adds the map to the map database when it is new and stores the BSP's CRC32 (`bspCrc`, 8 lower-case hex digits; null when the plugin could not read the file) as the version the servers run, which tells staff when the pictures are of an older version. Official servers only.",
	domain: "maps",
	emitters: ["titan-maps"],
	limits: { perServerPerMinute: 6 },
	payload: z.object({
		bspCrc: z
			.string()
			.regex(/^[0-9a-f]{8}$/, "Invalid CRC")
			.nullable()
			.default(null),
		/** BSP file size in bytes, 0 when unknown. */
		bspSize: z.number().int().min(0).max(4_294_967_295).default(0),
		map: MapName,
	}),
	result: z.object({ counted: z.boolean(), created: z.boolean() }),
	serverScoped: true,
	type: "maps.loaded",
});

export const mapsPlaytime = defineEvent({
	class: "progress",
	description:
		"Seconds one player spent alive or waiting to respawn on RED or BLU on this map, split by class and team (spectating is not sent). The plugin flushes every minute, at round end, at map end and before the player's `session.end`. The server credits at most the wall-clock time since this session's previous credited flush (or its start) and clamps the rest (`clamped`); the credited seconds feed the map's hours, the class table, the player's own numbers and the rating rule (`MAP_RATING_MIN_MINUTES`).",
	domain: "maps",
	emitters: ["titan-maps"],
	limits: { perPlayerPerMinute: 6 },
	payload: z
		.object({
			map: MapName,
			slices: z.array(MapPlaytimeSlice).min(1).max(18),
		})
		.refine(
			(p) =>
				p.slices.reduce((sum, s) => sum + s.seconds, 0) <=
				MAP_PLAYTIME_MAX_SECONDS,
			"More than MAP_PLAYTIME_MAX_SECONDS in one flush"
		)
		.refine(
			(p) =>
				new Set(p.slices.map((s) => `${s.class}:${s.team}`)).size ===
				p.slices.length,
			"One slice per class and team"
		),
	result: z.object({
		clamped: z.number().int(),
		counted: z.boolean(),
		credited: z.number().int(),
	}),
	type: "maps.playtime",
});

export const mapsRoundEnd = defineEvent({
	class: "progress",
	description:
		"A round ended (`teamplay_round_win`, or a stalemate): winner, length in seconds, the human players at the end and the humans on RED and BLU with the most kills each made in one life. Counts the round, the team win, every listed player's round (and win), and the records: fastest and longest round (rounds with at least `MAP_RECORD_MIN_HUMANS` humans; fastest only from `MAP_RECORD_MIN_ROUND_SECONDS`) and most kills in one life. `played` lists how long everyone really played, also those who left before the end: a round of at least 2 minutes with 4 of them on each team for at least half of it counts in their win runs (not on idle servers), and each player in one gets a `winrun.result` notice. Not sent on MvM maps (waves are `mvm.wave`) or for the pre-game waiting round.",
	domain: "maps",
	emitters: ["titan-maps"],
	limits: { perServerPerMinute: 20 },
	payload: z.object({
		/** Human players on the server at round end (any team). */
		humans: z.number().int().min(0).max(101),
		map: MapName,
		/**
		 * Everyone who played the round, also those who left before its end.
		 * Older plugin builds do not send it. Not in `referencedPlayers`: the
		 * session of someone who left may be closed, and that must not refuse
		 * the round of everyone else.
		 */
		played: z.array(MapRoundPlayed).max(MAP_ROUND_PLAYERS_MAX).default([]),
		players: z.array(MapRoundPlayer).max(MAP_ROUND_PLAYERS_MAX).default([]),
		seconds: z.number().int().min(0).max(86_400),
		winner: z.enum(MAP_ROUND_WINNERS),
	}),
	referencedPlayers: (p) => p.players.map((x) => x.steamId),
	result: z.object({
		counted: z.boolean(),
		/** Record kinds this round set (`fastest-round`, `longest-round`, `most-kills-life`). */
		records: z.array(z.string()),
	}),
	serverScoped: true,
	type: "maps.round.end",
});

export const mapsKills = defineEvent({
	class: "progress",
	description:
		"Kills on this map since the last flush, up to `MAP_KILLS_PER_EVENT` rows, each with the killer's and the victim's class, team and position (x, y in world units) and the assister. The plugin flushes at 32 rows, every 10 seconds, at round end and before any listed player's `session.end`; it leaves out every kill in which a bot killed or died and Dead Ringer feign deaths. Counts kills, deaths and assists per map, class and player; positions go into the map's heatmap sample (`MAP_HEAT_POINTS_PER_MONTH` per map and month, reservoir-sampled).",
	domain: "maps",
	emitters: ["titan-maps"],
	limits: { perServerPerMinute: 120 },
	payload: z.object({
		kills: z.array(MapKillRow).min(1).max(MAP_KILLS_PER_EVENT),
		map: MapName,
	}),
	referencedPlayers: (p) =>
		p.kills.flatMap((k) =>
			[k.victim.steamId, k.killer?.steamId, k.assister].filter(
				(id): id is string => typeof id === "string"
			)
		),
	result: z.object({ counted: z.number().int() }),
	serverScoped: true,
	type: "maps.kills",
});

export const mapsObjective = defineEvent({
	class: "progress",
	description:
		"An objective was taken: a control point captured (`teamplay_point_captured`), a flag captured (`teamplay_flag_event` capture) or a payload delivered. Position (x, y in world units) of the point, the capture zone or the cart, the capping team and the human cappers. Counts the map's captures and adds a heatmap point.",
	domain: "maps",
	emitters: ["titan-maps"],
	limits: { perServerPerMinute: 60 },
	payload: z.object({
		cappers: z.array(SteamId64).max(32).default([]),
		kind: z.enum(MAP_OBJECTIVE_KINDS),
		map: MapName,
		team: MapTeam,
		x: Coord,
		y: Coord,
	}),
	referencedPlayers: (p) => p.cappers,
	result: z.object({ counted: z.boolean() }),
	serverScoped: true,
	type: "maps.objective",
});

export const mapsRate = defineEvent({
	class: "social",
	description:
		"The player rated the map 1 to 5 stars in the in-game menu (`!rate`, or the menu at the first round end after `MAP_RATING_MIN_MINUTES`). The server decides: the player needs that many minutes on this map, summed across visits, from official servers' `maps.playtime`; else `outcome: too-early` and nothing is stored. One rating per player and map; a new vote replaces the old one. The same rule as `PUT /api/maps/:name/rating` on the website. The result carries the new average for the chat line.",
	domain: "maps",
	emitters: ["titan-maps"],
	immediate: true,
	limits: { perPlayerPerMinute: 6 },
	payload: z.object({
		map: MapName,
		stars: z.number().int().min(1).max(5),
	}),
	result: z.object({
		/** Mean of the map's ratings after this vote (0 when none). */
		average: z.number(),
		count: z.number().int(),
		minutesToRate: z.number().int(),
		outcome: z.enum(MAP_RATE_OUTCOMES),
		/** The player's stored stars (null when none). */
		stars: z.number().int().nullable(),
	}),
	type: "maps.rate",
});

export const mapsRatePrompt = defineEvent({
	class: "settings",
	description:
		"The player's answer to the rating menu other than a vote: `later` (ask again on the next visit of this map), `never` (never open the menu for this map by itself; `!rate` still works) or `ask` (undo `never`). Stored per player and map; the newest answer by `occurredAt` wins.",
	domain: "maps",
	emitters: ["titan-maps"],
	limits: { perPlayerPerMinute: 10 },
	payload: z.object({
		choice: z.enum(MAP_PROMPT_CHOICES),
		map: MapName,
	}),
	result: z.object({ applied: z.boolean() }),
	type: "maps.rate.prompt",
});

export const mapsFeedback = defineEvent({
	class: "social",
	description:
		"The player's written feedback about the map (`!feedback <text>`), for staff on the map's page. The server cleans the text to `MAP_FEEDBACK_MAX` characters and limits each player to one message per `MAP_FEEDBACK_GAP_SECONDS` and `MAP_FEEDBACK_PER_DAY` per 24 hours; over that the outcome is `wait` with the seconds left and nothing is stored. A community or dev server's feedback is `not-counted`.",
	domain: "maps",
	emitters: ["titan-maps"],
	immediate: true,
	limits: { perPlayerPerMinute: 6 },
	payload: z.object({
		map: MapName,
		text: cleanString(MAP_FEEDBACK_MAX).pipe(z.string().min(1)),
	}),
	result: z.object({
		outcome: z.enum(MAP_FEEDBACK_OUTCOMES),
		/** Seconds until the player may send again (`wait` only, else 0). */
		waitSeconds: z.number().int(),
	}),
	type: "maps.feedback",
});

/* ------------------------------ read endpoints ----------------------------- */

/** `GET /maps/rating?map=&steamId=` (server token): may the menu open for this player? */
export const MapRatingStatusQuery = z.object({
	map: MapName,
	steamId: SteamId64,
});

export const MapRatingStatus = z.object({
	/** Mean of the map's ratings (0 when none). */
	average: z.number(),
	/** True once the player has `MAP_RATING_MIN_MINUTES` on the map. */
	canRate: z.boolean(),
	count: z.number().int(),
	map: z.string(),
	minutesToRate: z.number().int(),
	/** The player's menu choice for this map (`ask` when never answered). */
	prompt: z.enum(MAP_PROMPT_CHOICES),
	/** Seconds the server has recorded for the player on this map. */
	secondsPlayed: z.number().int(),
	/** The player's current stars, null when not rated. */
	stars: z.number().int().nullable(),
	steamId: z.string(),
});
export type MapRatingStatus = z.infer<typeof MapRatingStatus>;

/**
 * `GET /maps/pool` (server token): the rotation staff gave the calling server
 * in the admin panel. Null: no pool, the server plays its own rotation file.
 * The pool of the server's template (`template`, null: none) wins over a pool
 * given to the server itself.
 */
export const MapPoolResponse = z.object({
	pool: z
		.object({
			/**
			 * Every map with its UMC group (null: no group) and the popfiles
			 * switched off on it, in play order. A map may sit in two groups.
			 */
			entries: z.array(
				z.object({
					group: z.string().nullable(),
					map: MapName,
					offMissions: z.array(z.string()),
				})
			),
			id: z.string(),
			/**
			 * The map cycle: map names in play order, each once (servers before
			 * `entries`). A pool with vote groups and also maps without a group
			 * has only the maps without a group here.
			 */
			maps: z.array(MapName),
			name: z.string(),
			/** Popfile names (without `.pop`) titan-mvm leaves out of its choice. */
			offMissions: z.array(z.string()),
			/** Goes up by one with every save. */
			revision: z.number().int(),
			/**
			 * Only for a Multi-Mod pool: the whole umc_mapcycle.txt, one line each
			 * and to be written as it is. `hash` changes with the lines, also when
			 * the revision does not (a map put on hold). A pool without it is
			 * written from `entries`.
			 */
			umc: z
				.object({ hash: z.string(), lines: z.array(z.string()) })
				.optional(),
		})
		.nullable(),
	template: TemplateRef.nullable(),
});
export type MapPoolResponse = z.infer<typeof MapPoolResponse>;
