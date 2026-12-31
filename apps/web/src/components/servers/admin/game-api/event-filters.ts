import { readPlayerQuery } from "@/components/admin/pickers/player-query";

/** Statuses the event audit can filter by. */
export const EVENT_STATUSES = ["applied", "rejected", "expired"] as const;

export interface EventFilterInput {
	flagged: boolean;
	/** null: every server. */
	serverId: string | null;
	/** null: any status. */
	status: string | null;
	steamId: string;
	type: string;
}

/** The player box has text that is no full SteamID yet, so it filters nothing. */
export const playerUnread = (text: string): boolean =>
	text.trim() !== "" && !readPlayerQuery(text)?.steamId;

/**
 * Query params of `/api/game/v1/admin/events` for the filter bar: only set
 * filters are sent, text is trimmed, and a SteamID is sent once it is a full
 * one in any format (STEAM_0:1:123, [U:1:246], 7656…, a /profiles/ link), as
 * a SteamID64.
 */
export function eventAuditParams({
	flagged,
	serverId,
	status,
	steamId,
	type,
}: EventFilterInput): Record<string, string> {
	const player = readPlayerQuery(steamId)?.steamId;
	return {
		...(serverId ? { serverId } : {}),
		...(status ? { status } : {}),
		...(flagged ? { flagged: "1" } : {}),
		...(type.trim() ? { type: type.trim() } : {}),
		...(player ? { steamId: player } : {}),
	};
}
