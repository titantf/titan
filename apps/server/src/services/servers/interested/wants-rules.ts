// Who wants to play what (titantf/titan#2202) without a database: every sign
// of one player for one target is one want, and the order of the list.
import type { InterestedState } from "@hype/contracts/interested";

/** How a player shows it: a press, their party, the queue, "Challenge now". */
export type Way = "challenge" | "party" | "pick" | "queue";

/** One sign: a row of one of the four. */
export interface Sign {
	at: Date;
	by: Way;
	/** Their party looks for players: they count while they play it too. */
	looking?: boolean;
	steamId: string;
	target: string;
	userId: string;
}

export interface Want {
	/** Their first sign. */
	at: Date;
	by: ReadonlySet<Way>;
	looking: boolean;
	steamId: string;
	userId: string;
}

/** Every player once for each target, who came first first. */
export function groupWants(signs: readonly Sign[]): Map<string, Want[]> {
	const found = new Map<string, Map<string, Want>>();
	const inOrder = [...signs].sort(
		(a, b) =>
			a.at.getTime() - b.at.getTime() || a.userId.localeCompare(b.userId)
	);
	for (const { at, by, looking = false, steamId, target, userId } of inOrder) {
		const wants = found.get(target) ?? new Map<string, Want>();
		const old = wants.get(userId);
		wants.set(userId, {
			at: old?.at ?? at,
			by: new Set([...(old?.by ?? []), by]),
			looking: looking || old?.looking === true,
			steamId,
			userId,
		});
		found.set(target, wants);
	}
	return new Map(
		[...found].map(([target, wants]) => [target, [...wants.values()]])
	);
}

/** Who plays it is no longer waiting for company, unless their party is. */
export const stillWanting = (
	wants: readonly Want[],
	isPlaying: (steamId: string) => boolean
): Want[] => wants.filter((want) => want.looking || !isPlaying(want.steamId));

const WAYS = ["party", "queue", "challenge", "pick"] as const;

/** How the player asking takes part. */
export const takesPart = (
	want: Want | undefined,
	playing: boolean
): InterestedState["on"] =>
	WAYS.find((way) => want?.by.has(way)) ?? (playing ? "playing" : null);

export interface Listed {
	/** The newest sign. */
	at: number;
	state: Pick<InterestedState, "count" | "needed" | "on">;
}

const own = ({ state: { on } }: Listed) => on !== null && on !== "playing";
const left = ({ state: { count, needed } }: Listed) =>
	Math.max(0, needed - count);

/** The player's own first, then the fewest still needed, then the newest. */
export const listOrder = (a: Listed, b: Listed): number =>
	Number(own(b)) - Number(own(a)) || left(a) - left(b) || b.at - a.at;
