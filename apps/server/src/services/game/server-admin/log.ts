// server-admin: `admin.log` — staff actions logged in game (legacy
// titan/event.sp `OnLogAction` → `INSERT INTO serverlogs`) and fail-open
// checks (§7.5: every such join is reviewable): `banCheckSkipped` (joined
// without a ban check) and `rolesCheckSkipped` (no live roles answer: the player
// kept the last cached flags, or none). The plugin waits for an answer that is
// only late (#4174), so the reason it sends says what was wrong.
// A fail-open join also opens (or bumps) the server's alert of that kind,
// shown with the other alerts on the staff game API page; a new alert is
// posted to the staff Discord channel. An alert quiet for 24 h is closed by
// the next skip, which opens a fresh one. docs/game/STAFF-SYNC.md
// `mvmStalled` (#411) rides the same path: titan-mvm reports an MvM or Machine
// Attacks wave whose robots stopped spawning, or a wave stuck at 0 with players
// on, once per incident; an alert quiet for 30 min is closed by the next
// report, so a new incident pages staff again.
// A server without the `admin` capability sends the same three kinds through
// POST /server/staff-alert (staff-alert.ts, #3159); both share one open alert.
// A recognised kick, mute, gag, silence or warning (`action`) pays the actor
// admin XP, and its undo can take it back (admin-xp/hooks-comms.ts).
import type { mongoose } from "@hype/db";
import { GameAlertModel, ServerLogModel } from "@hype/db";
import { adminLog } from "@hype/game-contract";
import { log as logger } from "evlog";

import { gameCommXp } from "../../admin-xp/hooks-comms";
import { markNetworkGag, networkGagChange } from "../../chat/network-gags";
import { registerEvent, storePayloadAs } from "../core/registry";
import type { GameServerCtx } from "../core/types";
import { hideIps, hidePayloadIps } from "./ip-bans";
import { postAdminDiscord } from "./notify";

export type SkipKind = "banCheckSkipped" | "rolesCheckSkipped" | "mvmStalled";
const SKIP_QUIET_MS = 24 * 60 * 60 * 1000;

const SKIPS: Record<
	SkipKind,
	{
		alert: string;
		discord: string;
		log: string;
		/** An open alert this quiet is closed by the next report (default 24 h). */
		quietMs?: number;
		title: string;
	}
> = {
	banCheckSkipped: {
		alert:
			"Players joined without a ban check: the server got no ban answer from the API (see the reason), so bans were not enforced for them until it came.",
		discord:
			"a player joined without a ban check (%s). Bans are not enforced for players like this until the API answers.",
		log: "joined without a ban check",
		title: "Ban checks skipped",
	},
	mvmStalled: {
		alert:
			"MvM stalled: robots stopped spawning in an active wave, or the wave stayed at 0 with players on. Change the map or restart the server.",
		discord:
			"MvM stalled (%s). Players are waiting on robots that do not come: change the map or restart the server.",
		log: "was on the server when MvM stalled",
		quietMs: 30 * 60 * 1000,
		title: "MvM robots not spawning",
	},
	rolesCheckSkipped: {
		alert:
			"Players joined and the server got no live staff rights from the API (see the reason): they keep their last known rights, so a recent staff change may not have reached them.",
		discord:
			"a player's staff rights could not be refreshed (%s). They change as soon as the API answers.",
		log: "joined without a live roles check",
		title: "Roles checks skipped",
	},
};

/** What staff read on Discord about an alert of this kind. */
export const skipText = (kind: SkipKind, reason: string): string =>
	SKIPS[kind].discord.replace("%s", () => reason || "unknown");

export const skipTitle = (kind: SkipKind): string => SKIPS[kind].title;

/** The staff Discord line of a newly opened alert: server name first. */
export const skipDiscordLine = (
	kind: SkipKind,
	serverName: string,
	reason: string
): string => `${serverName}: ${skipText(kind, reason)}`;

export const isSkipKind = (kind: string): kind is SkipKind => kind in SKIPS;

/** Open or bump the server's `kind` alert. True when it was opened. */
export async function flagCheckSkipped(
	kind: SkipKind,
	server: Pick<GameServerCtx, "_id">,
	reason: string,
	at: Date,
	session?: mongoose.ClientSession
): Promise<boolean> {
	const open = { kind, resolvedAt: null, serverId: server._id };
	const quietSince = new Date(
		at.getTime() - (SKIPS[kind].quietMs ?? SKIP_QUIET_MS)
	);
	await GameAlertModel.updateMany(
		{ ...open, "data.lastAt": { $lt: quietSince } },
		{ $set: { resolvedAt: at } },
		{ session }
	);
	const res = await GameAlertModel.updateOne(
		open,
		{
			$inc: { "data.joins": 1 },
			$set: { "data.lastAt": at, "data.lastReason": reason || "unknown" },
			$setOnInsert: { message: SKIPS[kind].alert },
		},
		{ session, upsert: true }
	);
	return res.upsertedCount > 0;
}

/** Open or bump the server's `banCheckSkipped` alert. True when it was opened. */
export const flagBanCheckSkipped = (
	server: GameServerCtx,
	reason: string,
	at: Date,
	session?: mongoose.ClientSession
): Promise<boolean> =>
	flagCheckSkipped("banCheckSkipped", server, reason, at, session);

/** What the staff log shows: the check that was skipped for a player, or `text`. */
function logMessage(
	skip: SkipKind | null,
	who: { name: string; steamId: string },
	text: string
): string {
	if (!skip) {
		return text;
	}
	const reason = text ? `: ${text}` : "";
	return `"${who.name} <${who.steamId}><>" ${SKIPS[skip].log}${reason}`;
}

/** Tell staff an alert opened, once it is saved. Best effort: never throws. */
function announceSkip(kind: SkipKind, serverName: string, text: string): void {
	logger.warn({
		action: "game.alert.opened",
		kind,
		reason: text || "unknown",
		server: serverName,
	});
	postAdminDiscord(
		SKIPS[kind].title,
		skipDiscordLine(kind, serverName, text)
	).catch(() => undefined);
}

export function registerAdminLog(): void {
	// The game events view keeps these 400 days: no address in a message.
	storePayloadAs(adminLog, hidePayloadIps);
	registerEvent(adminLog, async (ctx, p, session) => {
		if (!ctx.steamId) {
			return ctx.reject("NO_ACTOR");
		}
		const name = p.name || ctx.profile?.name || "";
		const skip = isSkipKind(p.kind) ? p.kind : null;
		// Moderators read this log: no address, wherever the plugin left one (#673).
		const text = hideIps(p.message);
		const message = logMessage(skip, { name, steamId: ctx.steamId }, text);
		const [doc] = await ServerLogModel.create(
			[
				{
					actorId: ctx.userId ?? undefined,
					createdAt: ctx.occurredAt,
					hostname: ctx.server.name,
					message,
					name,
					status: "optional",
					steamId: ctx.steamId,
				},
			],
			{ session }
		);
		const opened =
			!!skip &&
			(await flagCheckSkipped(skip, ctx.server, text, ctx.occurredAt, session));
		if (skip && opened) {
			ctx.afterCommit(() => announceSkip(skip, ctx.server.name, text));
		}
		gameCommXp(ctx, p);
		// A gag or mute here also keeps the player's lines off the other servers (#813).
		const gag = networkGagChange(p.action);
		if (gag && p.targetSteamId) {
			await markNetworkGag(p.targetSteamId, gag, ctx.occurredAt);
		}
		ctx.audit({
			kind: p.kind,
			...(p.targetSteamId ? { targetSteamId: p.targetSteamId } : {}),
		});
		return { logId: doc ? String(doc._id) : null };
	});
}
