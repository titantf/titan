const STEAMID64_RE = /^\d{17}$/u;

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

/**
 * Query params of `/api/game/v1/admin/events` for the filter bar: only set
 * filters are sent, text is trimmed, and a SteamID is sent once it is a full
 * SteamID64 (17 digits).
 */
export function eventAuditParams({
	flagged,
	serverId,
	status,
	steamId,
	type,
}: EventFilterInput): Record<string, string> {
	return {
		...(serverId ? { serverId } : {}),
		...(status ? { status } : {}),
		...(flagged ? { flagged: "1" } : {}),
		...(type.trim() ? { type: type.trim() } : {}),
		...(STEAMID64_RE.test(steamId.trim()) ? { steamId: steamId.trim() } : {}),
	};
}
