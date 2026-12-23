// The player cards of a list of guests (#1470): one batched read (core/
// user-cards.ts) for everything the site shows beside a name.
//
// Only what every page already shows of any player goes out, a private profile
// included: no user id, no real role (undercover staff, #1242), no old id. The
// play streak is not here: GET /api/social/streaks leaves private profiles out.
import type { PlayerCard, PlayerCards } from "@hype/contracts/social";

import {
	loadUserCards,
	USER_BADGE_LABELS,
	type UserCard,
} from "../core/user-cards";
import { cached } from "../stats/cache";

const CACHE_MS = 60_000;

const toPlayerCard = (card: UserCard): PlayerCard => ({
	avatar: card.avatar,
	badge: card.badge
		? { kind: card.badge, label: USER_BADGE_LABELS[card.badge] }
		: null,
	birthday: card.birthday,
	contributor: card.contributor ?? null,
	flair: card.flair,
	guild: card.guild ?? null,
	level: card.level,
	name: card.name,
	nameColor: card.nameColor,
	plus: card.plus,
	rebirths: card.rebirths,
	steamId: card.steamId,
	tags: card.tags,
	title: card.title,
});

/** The cards of `steamIds`, by SteamID64, uncached. */
export async function readPlayerCards(
	steamIds: readonly string[]
): Promise<PlayerCards> {
	const cards = await loadUserCards(steamIds, { by: "steamId" });
	return {
		players: Object.fromEntries(
			[...cards].map(([steamId, card]) => [steamId, toPlayerCard(card)])
		),
	};
}

/**
 * GET /api/social/players: the same answer for everybody, at most a minute
 * old. The order of the ids and repeats do not matter.
 */
export function playerCards(steamIds: readonly string[]): Promise<PlayerCards> {
	const ids = [...new Set(steamIds)].sort();
	return cached(`social:player-cards:${ids.join(",")}`, CACHE_MS, () =>
		readPlayerCards(ids)
	);
}
