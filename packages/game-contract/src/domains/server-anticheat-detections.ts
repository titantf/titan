// Domain contract: server-admin, what the anti-cheat (StAC) saw a player do
// (titantf/titan#2911).
//
//   POST /server/anticheat-detections   game/server/stac-watch.py on the server's host
//
// One report is about one player: what StAC logged since the report before.
// The API keeps it for staff and tells them in the staff tickets channel.
// Nobody is banned for it, and no player may read it. Official servers only.
import { z } from "zod";

import { cleanString, SteamId64, UnixSeconds } from "../common";

/** What staff read for each kind. The kinds are HEADS in stac-watch.py. */
export const ANTICHEAT_DETECTION_LABELS = {
	aimSnap: "Aim snap",
	badName: "Forbidden characters in the name",
	bhop: "Perfect bunny hops",
	cheatCommand: "Known cheat setting or command",
	cmdnumSpike: "Command number jump",
	cvar: "Game setting out of range",
	fakeAchievement: "Fake achievement",
	fakeAngles: "Impossible view angles",
	invalidCommand: "Invalid input data",
	newlinePrint: "Line break in chat",
	other: "Other",
	playerperf: "playerperf command (crit hacks)",
	silentAim: "Silent aim",
	triggerbot: "Triggerbot",
} as const;
export type AnticheatDetectionKind = keyof typeof ANTICHEAT_DETECTION_LABELS;

export const ANTICHEAT_DETECTION_KINDS = Object.keys(
	ANTICHEAT_DETECTION_LABELS
) as [AnticheatDetectionKind, ...AnticheatDetectionKind[]];

export const AnticheatDetectionsBody = z
	.object({
		/** The last detection in it. The same player and time again is the same report. */
		at: UnixSeconds,
		kinds: z
			.array(
				z
					.object({
						count: z.number().int().min(1).max(1_000_000),
						kind: z.enum(ANTICHEAT_DETECTION_KINDS),
						/** Of `count`: while the player's connection was bad, as StAC saw it. */
						lagging: z.number().int().min(0).max(1_000_000),
					})
					.strict()
			)
			.min(1)
			.max(ANTICHEAT_DETECTION_KINDS.length)
			.refine(
				(kinds) => new Set(kinds.map((k) => k.kind)).size === kinds.length,
				{
					message: "each kind once",
				}
			),
		/** The player's name in the game. */
		name: cleanString(64),
		steamId: SteamId64,
	})
	.strict();
export type AnticheatDetectionsBody = z.infer<typeof AnticheatDetectionsBody>;

export const AnticheatDetectionsResponse = z.object({ ok: z.literal(true) });
