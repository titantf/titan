// Domain contract: presentation-gamemodes, the Mann vs. Machine missions of
// each game server (titantf/titan#1488). Staff switch missions on and off in
// mission pools (admin panel, Servers > Mission pools); titan-mvm reads the
// result and uses it from the next map change.
//
//   GET  /mvm/missions?have=<hash>          every mission the server may play
//   GET  /mvm/missions/file?name=&part=     the file of one that titan keeps
//   POST /mvm/missions/report               once per map: what it plays
//
// The server keeps the last list on disk, so a map change while titan.tf is
// away plays the same missions. Without any list it plays all installed ones.
import { z } from "zod";

import { optionalText } from "../common";

/** Characters of a mission file in one part; the file is plain ASCII. */
export const MISSION_FILE_PART_CHARS = 24_000;
/** Most mission names in the `missing` list of a report. */
export const MISSION_REPORT_MISSING_MAX = 20;

const HASH_RE = /^[0-9a-f]{16}$/;
const missionName = z.string().trim().min(1).max(63);

export const MvmMissionsQuery = z.object({
	/** `hash` of the list the server has; anything else gets the whole list. */
	have: z.string().max(64).optional(),
});
export type MvmMissionsQuery = z.infer<typeof MvmMissionsQuery>;

/** One mission the server may play: in the random pick, the menu and votes. */
export const MvmMission = z.object({
	/** Shown name, for a mission that does not ship with the servers. */
	label: z.string().nullable(),
	/** Name of the player who made it (Mission Maker), for the menu and votes. */
	maker: z.string().nullable(),
	/** Popfile without `.pop`. */
	name: z.string(),
	/**
	 * Of the file titan keeps: the server fetches it when it has another one.
	 * Null: the file ships with the servers.
	 */
	sha256: z.string().nullable(),
	/** How often the random pick takes it, against the others: 1 to 10. */
	weight: z.number().int().min(1),
});
export type MvmMission = z.infer<typeof MvmMission>;

/**
 * `GET /mvm/missions` (server token): the missions of every map that are on.
 * An installed mission that is not here is switched off. `missions` is null
 * when the server has this list already (`have` is `hash`).
 */
export const MvmMissionsResponse = z.object({
	hash: z.string().regex(HASH_RE),
	missions: z.array(MvmMission).nullable(),
});
export type MvmMissionsResponse = z.infer<typeof MvmMissionsResponse>;

export const MvmMissionFileQuery = z.object({
	name: missionName,
	/** 1 to `parts`. */
	part: z.coerce.number().int().min(1).max(1000).default(1),
});
export type MvmMissionFileQuery = z.infer<typeof MvmMissionFileQuery>;

/**
 * `GET /mvm/missions/file` (server token): one part of a mission file. The
 * parts belong together when `sha256` is the same in each; the whole file has
 * `bytes` bytes.
 */
export const MvmMissionFileResponse = z.object({
	bytes: z.number().int().min(1),
	name: z.string(),
	part: z.number().int().min(1),
	parts: z.number().int().min(1),
	sha256: z.string(),
	text: z.string(),
});
export type MvmMissionFileResponse = z.infer<typeof MvmMissionFileResponse>;

/**
 * `POST /mvm/missions/report` (server token), once per mvm_ map: the list the
 * server uses on this map and what is wrong with it. The admin panel shows it.
 */
export const MvmMissionsReportBody = z.object({
	/** `hash` of the list in use; null: none yet, it plays all installed ones. */
	hash: z.string().regex(HASH_RE).nullable(),
	/** Installed missions of its maps that are switched off. */
	installedOff: z.number().int().min(0).max(10_000),
	map: z.string().trim().min(1).max(63),
	/** Missions of its maps that are on, but whose file it does not have. */
	missing: z.array(optionalText(63)).max(MISSION_REPORT_MISSING_MAX),
	/** All of those; `missing` names the first ones. */
	missingCount: z.number().int().min(0).max(10_000),
	/** The map has a nav file: without one robots cannot walk. */
	nav: z.boolean(),
	/** Missions of this map that the server plays. */
	offered: z.number().int().min(0).max(10_000),
	/** Missions of all its maps that the server plays. */
	playable: z.number().int().min(0).max(10_000),
	/** The rafmod server extension runs. */
	rafmod: z.boolean(),
});
export type MvmMissionsReportBody = z.infer<typeof MvmMissionsReportBody>;

export const MvmMissionsReportResponse = z.object({ ok: z.literal(true) });
export type MvmMissionsReportResponse = z.infer<
	typeof MvmMissionsReportResponse
>;
