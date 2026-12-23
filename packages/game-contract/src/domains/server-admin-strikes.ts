// Domain contract: server-admin, strikes given in game (#221).
//
// `admin.strike` [admin]: `sm_strike <target> <reason>` and "Give a strike" in
// the admin menu. Unlike `admin.ban` it carries no ban length. The API counts
// the strike, and the strike that reaches the limit makes the permanent ban
// there, on the website's own ban path, so the 7-day cap of in-game bans stays
// what it is. "Strike 2 of 3" always comes from the result: the plugin does
// not count and never bans by itself.
//
// `ADMIN_STRIKE_NOTICE`: a strike from the website, for a player who is in
// game: `{ active, banned, limit, reason }`. A strike given in game sends no
// notice; its result tells titan-admin what to print.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import {
	cleanString,
	ObjectIdString,
	optionalText,
	SteamId64,
} from "../common";
import { defineEvent } from "../registry";

/** A second in-game strike on the same player within this time is refused. */
export const ADMIN_STRIKE_COOLDOWN_SECONDS = 600;

/** Notice kind of a strike given on the website (see the file header). */
export const ADMIN_STRIKE_NOTICE = "admin.strike";

export const AdminStrikePayload = z
	.object({
		/** Display name of the actor at the time. */
		name: optionalText(64),
		reason: cleanString(256).refine((s) => s.length >= 3, "reason is required"),
		targetName: optionalText(64),
		targetSteamId: SteamId64,
	})
	.strict();

export const AdminStrikeResult = z
	.object({
		/** Strikes that count for the player now, this one included. */
		active: z.number().int().min(1),
		/** This strike reached the limit: a permanent ban everywhere follows. */
		banned: z.boolean(),
		/** Strikes that make a permanent ban (a website setting). */
		limit: z.number().int().min(1),
		strikeId: ObjectIdString,
		/**
		 * The limit is reached, but the actor's role covers only some servers:
		 * a 7-day ban there now, and the permanent ban waits on the website.
		 */
		waiting: z.boolean(),
	})
	.strict();

export const adminStrike = defineEvent({
	class: "admin",
	description:
		"Strike by the event's player (the actor) on a player of this server (#221). Same checks as `admin.ban`: the ban right, not yourself, only a target the actor outranks who is on this server or left it less than 1 h ago, and an actor session open for at least 2 min. The owner can not be struck (`TARGET_IMMUNE`), a target without a website account is refused (`NO_ACCOUNT`), one player gets at most one strike by hand per 10 minutes (`STRIKE_TOO_SOON`, `ADMIN_STRIKE_COOLDOWN_SECONDS`) and one actor gives at most 10 in-game strikes an hour (`RATE_LIMITED`). The strike that reaches the limit bans for good on the website and every server; for an actor whose role covers only some servers it bans for 7 days there and the permanent ban waits for staff with rights on every server (`waiting`).",
	domain: "server-admin",
	emitters: ["titan-admin"],
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 60 },
	payload: AdminStrikePayload,
	result: AdminStrikeResult,
	type: "admin.strike",
});
