import { PLAYER_REGIONS } from "@hype/contracts/player-regions";
import type {
	TitleCard,
	TitlePlayer,
	TitlesPage,
} from "@hype/contracts/titles";
import {
	REGION_OWNER_XP_BOOST_PCT,
	TITLE_ICONS,
	TITLE_TONES,
} from "@hype/contracts/titles-catalog";

// Layout only: the /titles page while it loads. Never shown; empty avatars
// load no picture, and the far-off move times never come due.

const player = (n: number): TitlePlayer => ({
	avatar: "",
	flair: null,
	name: ["Scoutmaster", "medic main", "Pyro Enjoyer"][n % 3] ?? "",
	nameColor: "",
	steamId: `7656119800000000${n}`,
});

const card = (n: number, label: string, region: string | null): TitleCard => ({
	boostPct: region ? REGION_OWNER_XP_BOOST_PCT : 0,
	holder: {
		awardedAt: "2026-12-01T00:00:00.000Z",
		player: player(n),
		rowId: `sample-${n}`,
		text: "gifted 14 players",
		value: 14,
	},
	how: "Most players gifted an item in one UTC day",
	icon: TITLE_ICONS[n % TITLE_ICONS.length] ?? "gift",
	id: `sample-${label}`,
	label,
	me: null,
	minimumText: "3 players",
	mostHeld: { player: player(n + 1), times: 4 },
	name: label,
	race: [1, 2, 3].map((place) => ({
		place,
		player: player(n + place),
		qualified: true,
		text: `${12 - place} players`,
		value: 12 - place,
	})),
	region,
	start: "Gift another player to get on the board.",
	state: "held",
	tone: TITLE_TONES[n % TITLE_TONES.length] ?? "gold",
});

const DAILY = [
	"The Generous",
	"The Tireless",
	"The Night Owl",
	"The Contractor",
	"The Completionist",
	"The Merchant",
];

export const SAMPLE_TITLES: TitlesPage = {
	daily: DAILY.map((label, n) => card(n, label, null)),
	day: "2026-12-01",
	movesAt: "2099-01-01T00:00:00.000Z",
	regions: PLAYER_REGIONS.map((region, n) =>
		card(n, `Owner of ${region.name}`, region.id)
	),
	viewer: null,
	week: "2026-11-30",
	weekMovesAt: "2099-01-05T00:00:00.000Z",
};
