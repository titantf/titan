// What the join button of a guild does for one player: the same rules as the
// server (services/guilds/membership.ts, joinGuild).
import type { GuildJoinResult } from "@hype/contracts/guilds";

import type { BoardRow } from "../types";

/**
 * - `accept`: the guild invited them, so they are in at once.
 * - `join`: anyone may join, also a player whose request still waits.
 * - `sent`: they asked, and an officer has not answered yet.
 * - `ask`: a press sends a request.
 * - `closed`: only invited players get in.
 */
export type JoinState = "accept" | "ask" | "closed" | "join" | "sent";

export function joinState(
	joinMode: BoardRow["joinMode"],
	pending: "invite" | "request" | null
): JoinState {
	if (pending === "invite") {
		return "accept";
	}
	if (joinMode === "open") {
		return "join";
	}
	if (pending === "request") {
		return "sent";
	}
	return joinMode === "request" ? "ask" : "closed";
}

/** What a press did. The server says it: the guild may have opened or closed since the page was loaded. */
export const joinedText = (
	status: GuildJoinResult["status"],
	tag: string
): string =>
	status === "joined"
		? `Welcome to [${tag}].`
		: "Request sent. An Officer will answer it.";

/** What the Leave question says about coming back. */
export const leaveText = (joinMode: BoardRow["joinMode"]): string =>
	joinMode === "open"
		? "Anyone may join this guild, so you can come back while it has a free seat."
		: "You can only come back if the guild lets you in again.";

/** What the question before removing a member says will happen. */
export const removeText = (joinMode: BoardRow["joinMode"]): string =>
	joinMode === "open"
		? "They are told they were removed. Anyone may join this guild, so they can join again."
		: "They are told they were removed and can only come back if the guild lets them in again.";
