// Staff alerts of a game server's own scripts (game/server/staff-alert.py):
// StAC is off, the gamedata check failed after a TF2 update, an update does not
// install, the disk is nearly full, or its files stay behind main. Posted in the
// staff tickets channel as the titan.tf bot (#1339),
// once per server, kind and time, so a script may send the same alert again
// when it got no answer.
// The plugins send theirs here too (#3159): a stalled MvM wave and joins without
// a ban or role check, the kinds of log.ts. Those also open or bump the server's
// alert on the staff game API page, and are posted once per open alert.
import { GameAlertModel } from "@hype/db";
import type { StaffAlertBody, StaffAlertKind } from "@hype/game-contract";

import { cardMessage } from "../../discord-feeds/card";
import {
	type PostDeps,
	type PostResult,
	postToFeed,
} from "../../discord-feeds/post";
import { discordText, wholeCharacters } from "../../discord-feeds/text";
import type { GameServerCtx } from "../core/types";
import { hideIps } from "./ip-bans";
import {
	flagCheckSkipped,
	isSkipKind,
	type SkipKind,
	skipText,
	skipTitle,
} from "./log";

const RED = 0xdc_26_26;
const GREEN = 0x2f_a8_43;
/** All log lines together (a card holds 4000 characters). */
const LOG_MAX = 1500;
const BACKTICKS = /`/g;

const CARDS: Record<
	Exclude<StaffAlertKind, SkipKind>,
	{ color: number; title: string }
> = {
	diskFull: { color: RED, title: "The disk of a game server is nearly full" },
	files: { color: RED, title: "A game server has old files" },
	gamedata: { color: RED, title: "TF2 update: gamedata check failed" },
	helperFailed: {
		color: RED,
		title: "A helper job of a game server keeps failing",
	},
	stacBack: { color: GREEN, title: "StAC anti-cheat is back" },
	stacOff: { color: RED, title: "StAC anti-cheat is OFF" },
	stacReloaded: { color: RED, title: "StAC anti-cheat was off" },
	updateFailed: { color: RED, title: "A TF2 update does not install" },
};

/** Log lines as a code block. A line can hold a player's name: no backticks. */
function logBlock(lines: string[]): string {
	const text = wholeCharacters(
		lines.filter(Boolean).join("\n").replace(BACKTICKS, "'").slice(-LOG_MAX)
	);
	return text ? `\n\`\`\`\n${text}\n\`\`\`` : "";
}

const upperFirst = (text: string): string =>
	text.charAt(0).toUpperCase() + text.slice(1);

/** The Discord message of an alert from the server staff know as `server`. */
export function staffAlertMessage(
	server: string,
	alert: StaffAlertBody
): Record<string, unknown> {
	const { kind } = alert;
	const card = isSkipKind(kind)
		? { color: RED, title: skipTitle(kind) }
		: CARDS[kind];
	const text = isSkipKind(kind)
		? upperFirst(skipText(kind, alert.message))
		: alert.message;
	return cardMessage({
		author: server,
		...card,
		description: `${discordText(text, 1000)}${logBlock(alert.log)}`,
		timestamp: new Date(alert.at * 1000),
	});
}

/** What makes two alerts of a kind the same one: the open alert, else the time. */
async function incidentOf(
	server: Pick<GameServerCtx, "_id">,
	kind: StaffAlertKind,
	{ at, message }: StaffAlertBody
): Promise<string> {
	if (!isSkipKind(kind)) {
		return String(at);
	}
	await flagCheckSkipped(kind, server, message, new Date());
	const open = await GameAlertModel.findOne(
		{ kind, resolvedAt: null, serverId: server._id },
		{ _id: 1 }
	).lean();
	return String(open?._id ?? at);
}

export async function postStaffAlert(
	server: Pick<GameServerCtx, "_id" | "name">,
	sent: StaffAlertBody,
	deps: PostDeps = {}
): Promise<PostResult> {
	const alert = {
		...sent,
		log: sent.log.map(hideIps),
		message: hideIps(sent.message),
	};
	const incident = await incidentOf(server, alert.kind, alert);
	return await postToFeed(
		"tickets",
		`staff-alert:${String(server._id)}:${alert.kind}:${incident}`,
		staffAlertMessage(server.name, alert),
		{},
		deps
	);
}
