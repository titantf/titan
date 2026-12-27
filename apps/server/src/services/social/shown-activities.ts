// Which public activities the home page and `GET /api/core/activities` show.
// Titan+ and weddings follow the same privacy switches as their posts in the
// feed (./activity-privacy.ts): a private profile, or the switch turned off,
// hides them. A divorce names the same two players, so it follows the wedding.
import { sharedPosts } from "./activity-privacy";

interface ActivityRow {
	payload?: unknown;
	type?: string | null;
}

const KIND_OF: Readonly<Record<string, string>> = {
	"plus.purchase": "plus_donation",
	"social.divorce": "marriage",
	"social.wedding": "marriage",
};

const steamIdIn = (player: unknown): unknown =>
	(player as { steamId?: unknown } | null | undefined)?.steamId;

/** The rows that everyone they are about shares. */
export async function shownActivities<T extends ActivityRow>(
	rows: readonly T[],
	actorSteamId: (row: T) => string | undefined
): Promise<T[]> {
	const drafts = rows.map((row) => {
		const p = (row.payload ?? {}) as Record<string, unknown>;
		return {
			authorSteamId: actorSteamId(row),
			kind: KIND_OF[row.type ?? ""] ?? "",
			payload: {
				accepterSteamId: steamIdIn(p.accepter ?? p.partner),
				proposerSteamId: steamIdIn(p.proposer ?? p.player),
			},
			row,
		};
	});
	return (await sharedPosts(drafts)).map(({ row }) => row);
}
