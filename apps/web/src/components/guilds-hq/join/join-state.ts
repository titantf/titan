// What the join button of a guild does for one player: the same rules as the
// server (services/guilds/membership.ts, joinGuild).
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

/** True when a press makes the player a member at once. */
export const joinsAtOnce = (state: JoinState): boolean =>
	state === "accept" || state === "join";
