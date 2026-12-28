// Domain contract: server-admin, staff alerts a game server's own scripts and
// plugins send (titantf/titan#1339, #3159).
//
//   POST /server/staff-alert   game/server/staff-alert.py on the server's host,
//                              titan/staff-alert.inc in the plugins
//
// The API posts them in the staff tickets channel as the titan.tf bot, so no
// game server holds a Discord secret. Official servers only.
import { z } from "zod";

import { cleanString, UnixSeconds } from "../common";

/**
 * - `stacOff`: the anti-cheat unloaded and did not come back;
 * - `stacReloaded`: it was off until titan-lock loaded it again;
 * - `stacBack`: it is loaded again after a `stacOff`;
 * - `gamedata`: the gamedata check failed after a TF2 update;
 * - `diskFull`: the disk of the machine is nearly full (health-check.sh, #2422);
 * - `updateFailed`: a TF2 update does not install (tf2-update.sh, #3188);
 * - `files`: missions or plugins on it stay behind main (files-check.py, #3160);
 * - `helperFailed`: a helper job on it keeps failing (health-check.sh, #4169).
 *
 * From the plugins, one post per incident; `message` is the cause:
 * - `mvmStalled`: the robots of an MvM wave stopped coming (titan-mvm, #411);
 * - `banCheckSkipped`, `rolesCheckSkipped`: a player joined without a ban or
 *   staff role check (titan-admin).
 */
export const STAFF_ALERT_KINDS = [
	"stacOff",
	"stacReloaded",
	"stacBack",
	"gamedata",
	"diskFull",
	"updateFailed",
	"files",
	"helperFailed",
	"mvmStalled",
	"banCheckSkipped",
	"rolesCheckSkipped",
] as const;
export type StaffAlertKind = (typeof STAFF_ALERT_KINDS)[number];

export const STAFF_ALERT_MESSAGE_MAX = 500;
export const STAFF_ALERT_LOG_LINES = 12;
export const STAFF_ALERT_LOG_LINE_MAX = 300;

export const StaffAlertBody = z
	.object({
		/** When it happened. The same kind and time again is the same alert, posted once. */
		at: UnixSeconds,
		kind: z.enum(STAFF_ALERT_KINDS),
		/** The log lines that name the cause. */
		log: z
			.array(cleanString(STAFF_ALERT_LOG_LINE_MAX))
			.max(STAFF_ALERT_LOG_LINES)
			.default([]),
		/** What staff read: plain text, no Markdown. */
		message: cleanString(STAFF_ALERT_MESSAGE_MAX).refine((s) => s.length > 0, {
			message: "message is required",
		}),
	})
	.strict();
export type StaffAlertBody = z.infer<typeof StaffAlertBody>;

export const StaffAlertResponse = z.object({ ok: z.literal(true) });
