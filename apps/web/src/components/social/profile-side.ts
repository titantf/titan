// The left column of a profile: the sections that need a read of their own.
// The server reads them with the page. For a signed-out first visit
// (lib/profile-visit.ts) the browser does, as the column comes near the
// screen: most of those pages are opened by a crawler that never gets there
// (#4196).
import type { TrophyShelf } from "@hype/contracts/bounty-head";
import type { Couple, CoupleOfResponse } from "@hype/contracts/chat";
import type { ProfileSection } from "@hype/contracts/profile-sections";
import type { PlayerBanHistory } from "@hype/contracts/public-bans";
import type { PlayerTitles } from "@hype/contracts/titles";
import type { WornLooks } from "@hype/contracts/worn-look";

import { maniacTitlesOf } from "./profile-maniac";

/** GET JSON: `apiGet` on the server, `api.get` in the browser. */
export type ReadApi = <T>(
	path: string,
	query?: Record<string, string>
) => Promise<T | null>;

/** What those sections show. Null: the read failed, and there is no card. */
export interface SideAnswers {
	/** Their bans on the Ban Board (#433). */
	bans: PlayerBanHistory | null;
	/** Who they are married to (#764). */
	couple: Couple | null;
	/** The Maniac titles they hold (#779). */
	maniac: PlayerTitles | null;
	/** When it was read, for "Ends" or "Ended" of a ban. */
	now: number;
	/** The bounty heads they took (#52). */
	trophies: TrophyShelf | null;
	/** What they last wore on our servers. */
	worn: WornLooks | null;
}

const READ_SECTIONS: ReadonlySet<ProfileSection> = new Set([
	"bans",
	"couple",
	"maniac",
	"trophies",
	"worn",
]);

/** Their bans, old mutes and gags as the Ban Board has them (#433). */
export const bansOf = (
	steamId: string,
	read: ReadApi
): Promise<PlayerBanHistory | null> =>
	read<PlayerBanHistory>(`/api/social/profiles/${steamId}/bans`, {
		type: "all",
	}).catch(() => null);

/** Reads all of it side by side. `readPublic` is for what everybody shares. */
export async function readSide(
	steamId: string,
	read: ReadApi,
	readPublic: ReadApi = read
): Promise<SideAnswers> {
	const [bans, couple, maniac, trophies, worn] = await Promise.all([
		bansOf(steamId, readPublic),
		read<CoupleOfResponse>(`/api/chat/couples/${steamId}`)
			.then((answer) => answer?.couple ?? null)
			.catch(() => null),
		maniacTitlesOf(steamId, read),
		read<TrophyShelf>(`/api/bounty-heads/players/${steamId}`).catch(() => null),
		read<WornLooks>(`/api/worn-look/players/${steamId}`).catch(() => null),
	]);
	return { bans, couple, maniac, now: Date.now(), trophies, worn };
}

/**
 * Cuts the column where the first section that needs a read stands. Whether
 * that one has a card is known only after the read, so everything below it
 * waits too: nothing that shows is pushed down later.
 */
export function splitSections(order: readonly ProfileSection[]): {
	later: ProfileSection[];
	ready: ProfileSection[];
} {
	const found = order.findIndex((id) => READ_SECTIONS.has(id));
	const at = found < 0 ? order.length : found;
	return { later: order.slice(at), ready: order.slice(0, at) };
}
