// Domain contract: server-admin, mutes and gags that hold on every server.
//
// basecomm (SourceMod) mutes and gags one player on one server, with no end,
// and forgets it at a reconnect or a map change. titan-admin
// (titan-admin/comms.sp) gives each one a length, sends it here and applies
// the `comms` section on every official server until it ends.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { SteamId64, UnixSeconds } from "../common";
import { defineEvent, defineSection } from "../registry";

/** The longest mute or gag from the game: 7 days, like an in-game ban. */
export const ADMIN_COMMS_MAX_MINUTES = 7 * 24 * 60;

export const adminComms = defineEvent({
	class: "admin",
	description:
		"Staff muted or gagged a player on this server, or anyone lifted it (a silence is one of each). It holds on every official server until `minutes` after the event, and replaces the one that runs; `minutes: 0` lifts it. One from a player vote or the server console stays on its server and is not sent. `until` is the end, or `null` when nothing runs (lifted, or over before the event arrived).",
	domain: "server-admin",
	emitters: ["titan-admin"],
	limits: { perServerPerMinute: 300 },
	payload: z
		.object({
			kind: z.enum(["gag", "mute"]),
			/** Length in minutes from the event on, 0 = lifted. */
			minutes: z.number().int().min(0).max(ADMIN_COMMS_MAX_MINUTES),
			targetSteamId: SteamId64,
		})
		.strict(),
	result: z.object({ until: UnixSeconds.nullable() }).strict(),
	serverScoped: true,
	type: "admin.comms",
});

export const CommsSection = z
	.object({
		/** When the gag (text chat) ends; null when there is none. */
		gagUntil: UnixSeconds.nullable(),
		/** When the mute (voice chat) ends; null when there is none. */
		muteUntil: UnixSeconds.nullable(),
	})
	.strict();

export const commsSection = defineSection({
	description:
		"Until when staff muted or gagged the player, on any official server. `titan-admin` applies it at join and on every update, and ends it by itself at that time. Any server that is not official always reads `null` twice.",
	domain: "server-admin",
	name: "comms",
	schema: CommsSection,
	visibility: "private",
});
