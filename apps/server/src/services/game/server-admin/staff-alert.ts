// Staff alerts of a game server's own scripts (game/server/staff-alert.py):
// StAC is off, the gamedata check failed after a TF2 update, or the disk is
// nearly full. Posted in the staff tickets channel as the titan.tf bot (#1339),
// once per server, kind and time, so a script may send the same alert again
// when it got no answer.
import type { StaffAlertBody, StaffAlertKind } from "@hype/game-contract";

import { cardMessage } from "../../discord-feeds/card";
import {
	type PostDeps,
	type PostResult,
	postToFeed,
} from "../../discord-feeds/post";
import { discordText } from "../../discord-feeds/text";

const RED = 0xdc_26_26;
const GREEN = 0x2f_a8_43;
/** All log lines together (a card holds 4000 characters). */
const LOG_MAX = 1500;
const BACKTICKS = /`/g;

const CARDS: Record<StaffAlertKind, { color: number; title: string }> = {
	diskFull: { color: RED, title: "The disk of a game server is nearly full" },
	gamedata: { color: RED, title: "TF2 update: gamedata check failed" },
	stacBack: { color: GREEN, title: "StAC anti-cheat is back" },
	stacOff: { color: RED, title: "StAC anti-cheat is OFF" },
	stacReloaded: { color: RED, title: "StAC anti-cheat was off" },
};

/** Log lines as a code block. A line can hold a player's name: no backticks. */
function logBlock(lines: string[]): string {
	const text = lines
		.filter(Boolean)
		.join("\n")
		.replace(BACKTICKS, "'")
		.slice(-LOG_MAX);
	return text ? `\n\`\`\`\n${text}\n\`\`\`` : "";
}

/** The Discord message of an alert from the server staff know as `server`. */
export function staffAlertMessage(
	server: string,
	alert: StaffAlertBody
): Record<string, unknown> {
	return cardMessage({
		author: server,
		...CARDS[alert.kind],
		description: `${discordText(alert.message, 1000)}${logBlock(alert.log)}`,
		timestamp: new Date(alert.at * 1000),
	});
}

export const postStaffAlert = (
	server: { _id: unknown; name: string },
	alert: StaffAlertBody,
	deps: PostDeps = {}
): Promise<PostResult> =>
	postToFeed(
		"tickets",
		`staff-alert:${String(server._id)}:${alert.kind}:${alert.at}`,
		staffAlertMessage(server.name, alert),
		{},
		deps
	);
