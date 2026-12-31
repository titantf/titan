/**
 * Layout samples for the loading screen of each leaderboard (see samples.ts):
 * only their shapes are measured, none of it is ever shown to anyone.
 */
import type { PetsLeaderboard } from "@hype/contracts/pets/boards";
import {
	PLAYER_REGIONS,
	type PlayerRegion,
} from "@hype/contracts/player-regions";
import type {
	ActivityRow,
	BountyHunterRow,
	BountyTargetRow,
	CasinoRow,
	DodgeballRow,
	PlaytimeRow,
	RichestRow,
} from "@hype/contracts/stats";
import type { RegionStandingRow } from "@hype/contracts/stats-regions";
import type { TitlesBoardRow } from "@hype/contracts/titles-board";

import { SAMPLE_OVERALL_ROWS } from "@/components/stats/samples";

/** One screen of rows: Skullet measures every cell before the page can paint. */
export const LOADING_ROWS = SAMPLE_OVERALL_ROWS.slice(0, 10);

const SOME = 1234;
const SOME_CENTS = 1_234_567;
const DATE = "2026-01-01T12:00:00.000Z";

export const LOADING_ACTIVITY: ActivityRow[] = LOADING_ROWS.map(
	({ player, rank }) => ({
		commentLiked: SOME,
		commentLikes: SOME,
		comments: SOME,
		forumCommentLiked: SOME,
		forumCommentLikes: SOME,
		forumComments: SOME,
		forumThreadReactions: SOME,
		player,
		postLiked: SOME,
		postLikes: SOME,
		posts: SOME,
		rank,
		score: 12_345,
		subscribed: SOME,
		threads: SOME,
		threadsReacted: SOME,
		threadsSubscribed: SOME,
	})
);

export const LOADING_ARCADE: CasinoRow[] = LOADING_ROWS.map(
	({ player, rank }) => ({
		coinflipLosses: 12,
		coinflipWins: 12,
		jackpotWins: 12,
		lotteriesWon: 12,
		player,
		rank,
		safesOpened: 12,
		wins: 12,
	})
);

export const LOADING_DODGEBALL: DodgeballRow[] = LOADING_ROWS.map(
	({ player, rank }) => ({
		player,
		rank,
		s1: { skillRating: SOME, topSpeed: 123 },
		s2: { seasonHigh: SOME, skillRating: SOME, topSpeed: 123 },
	})
);

export const LOADING_WANTED: BountyTargetRow[] = LOADING_ROWS.map(
	({ player, rank }) => ({
		bounties: 12,
		lastPlacedAt: DATE,
		look: null,
		player,
		rank,
		totalCents: SOME_CENTS,
	})
);

export const LOADING_HUNTERS: BountyHunterRow[] = LOADING_ROWS.map(
	({ player, rank }) => ({
		bounties: 12,
		collectedCents: SOME_CENTS,
		heads: 12,
		kills: 12,
		player,
		rank,
	})
);

export const LOADING_PLAYTIME: PlaytimeRow[] = LOADING_ROWS.map(
	({ player, rank }) => ({
		player,
		rank,
		seconds: 123_456,
		steamId: player.steamId,
	})
);

export const LOADING_RICHEST: RichestRow[] = LOADING_ROWS.map(
	({ player, rank }) => ({
		creditsCents: SOME_CENTS,
		itemsCents: SOME_CENTS,
		player,
		rank,
		totalCents: SOME_CENTS,
	})
);

export const LOADING_PETS: PetsLeaderboard = {
	computedAt: DATE,
	level: LOADING_ROWS.map(({ player, rank }) => ({
		level: 10,
		pet: { name: "", rarity: "Rare", speciesName: "Seal", unusual: null },
		player,
		rank,
		xp: SOME,
	})),
	rarest: [],
	species: [],
	speciesTotal: 0,
};

export const LOADING_TITLES: TitlesBoardRow[] = LOADING_ROWS.map(
	({ player, rank }) => ({
		best: { id: "gift-giver", times: 12 },
		count: 12,
		lastAt: DATE,
		place: rank,
		player: {
			avatar: player.avatar,
			legacyId: null,
			level: 250,
			name: player.name,
			nameColor: player.nameColor,
			steamId: player.steamId,
			userId: player.steamId,
			username: null,
		},
	})
);

const region = (
	id: PlayerRegion,
	name: string,
	index: number
): RegionStandingRow => ({
	averageScore: 12_345,
	countries: 12,
	id,
	name,
	players: SOME,
	rank: index + 1,
	score: 9_876_543,
	topPlayer: LOADING_ROWS[index]
		? { player: LOADING_ROWS[index].player, score: SOME }
		: null,
});

export const LOADING_REGIONS: RegionStandingRow[] = PLAYER_REGIONS.map(
	({ id, name }, index) => region(id, name, index)
);
