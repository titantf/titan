// The team changes a batch brings with it (titantf/titan#2966). The server's
// own events are applied after the players' events, so the live player list
// does not know them yet when the points of the same batch are counted.

/** Team of a player at a moment (unix seconds), as the game server told it. */
export interface TeamReport {
	at: number;
	team: number;
}

/** By steamId, in no order. */
export type TeamReports = ReadonlyMap<string, readonly TeamReport[]>;

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** The players an event names with a team; it is not validated yet. */
function playersIn({ payload, type }: Fields): unknown[] {
	if (!isFields(payload)) {
		return [];
	}
	if (type === "server.player") {
		return payload.action === "leave" ? [] : [payload];
	}
	return type === "server.heartbeat" && Array.isArray(payload.playerList)
		? payload.playerList
		: [];
}

/** Who was on which team, by the events of one batch. */
export function teamReports(events: readonly Fields[]): TeamReports {
	const out = new Map<string, TeamReport[]>();
	for (const event of events) {
		const at = event.occurredAt;
		if (typeof at !== "number") {
			continue;
		}
		for (const player of playersIn(event)) {
			if (
				isFields(player) &&
				typeof player.steamId === "string" &&
				typeof player.team === "number"
			) {
				const own = out.get(player.steamId) ?? [];
				own.push({ at, team: player.team });
				out.set(player.steamId, own);
			}
		}
	}
	return out;
}

/** Was the player on another team than `team` at any time in this window? */
export function wasElsewhere(
	reports: readonly TeamReport[],
	team: number,
	{ from, to }: { from: Date; to: Date }
): boolean {
	const told = reports
		.filter(({ at }) => at * 1000 <= to.getTime())
		.sort((a, b) => a.at - b.at);
	// The last one before the window says where it began.
	const first = told.findLastIndex(({ at }) => at * 1000 < from.getTime());
	return told.slice(Math.max(0, first)).some((report) => report.team !== team);
}
