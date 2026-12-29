// The players the gift recipient box offers (#839), ranked like every other
// player picker (#1056, services/social/player-suggestions.ts): the sender's
// recent contacts and online players before anything is typed, and contacts
// and online players first among the matches while typing.
import {
	matchingUserIds,
	type RankedPlayers,
	rankMatches,
	suggestPlayers,
} from "../social/player-suggestions";

/** At most this many suggestions. */
export const SUGGESTED_RECIPIENTS = 8;
/** Shortest name searched (legacy search_recipients: 3+ characters). */
const MIN_QUERY = 3;

export interface SuggestedRecipient {
	/** Newest interaction (ISO), or null. */
	at: string | null;
	avatar: string;
	/** Online, and AFK in the game (#200). Absent when not. */
	away?: boolean;
	id: string;
	name: string;
	online: boolean;
	/** Why they are suggested ("Friends", "Traded with you"), or null. */
	reason: string | null;
	steamId: string;
}

const toRecipients = ({
	profiles,
	signals,
}: RankedPlayers): SuggestedRecipient[] =>
	profiles.map((p) => {
		const s = signals.get(String(p.userId));
		return {
			at: s?.at ?? null,
			avatar: p.avatar ?? "",
			...(s?.away ? { away: true } : {}),
			id: String(p.userId),
			name: p.name ?? "",
			online: s?.online ?? false,
			reason: s?.reason ?? null,
			steamId: p.steamId,
		};
	});

/**
 * Contacts first (friends, trades, gifts, comments, guild mates), then the
 * players online now. Never the sender, and never a banned player, who
 * cannot receive gifts.
 */
export async function suggestRecipients(
	userId: string,
	limit = SUGGESTED_RECIPIENTS,
	now = new Date()
): Promise<SuggestedRecipient[]> {
	return toRecipients(await suggestPlayers(userId, limit, now));
}

/** Recipient search: the players a typed SteamID or name means. */
export async function searchRecipients(
	query: string,
	limit = 10
): Promise<{ id: string }[]> {
	const q = query.trim();
	if (q.length < MIN_QUERY) {
		return [];
	}
	return (await matchingUserIds(q, limit)).map((id) => ({ id }));
}

/** The search's matches (`items`, in its order) ranked for the sender. */
export async function rankRecipients(
	userId: string,
	q: string,
	items: { id: string }[],
	now = new Date()
): Promise<SuggestedRecipient[]> {
	const ranked = await rankMatches(
		userId,
		q,
		items.map((i) => i.id),
		Math.max(items.length, SUGGESTED_RECIPIENTS),
		now
	);
	return toRecipients(ranked);
}
