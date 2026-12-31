/**
 * Layout samples for the leaderboards and statistics loading screens. Skullet
 * renders the real table and tiles with these values to measure their shapes,
 * then hides every word and number behind skeleton blocks: none of it is ever
 * shown to anyone, and none of it is stored or sent anywhere.
 */
import type {
	Metric,
	OverallRow,
	StatisticsData,
	WindowCounts,
	WorldMapData,
} from "@hype/contracts/stats";
import type { BoardScope } from "@hype/contracts/stats-regions";

/** Names of different lengths, so the name column measures like a real one. */
const NAMES = [
	"Player name",
	"A longer player name",
	"Name",
	"Player",
	"Another player name",
];

const sampleRow = (index: number): OverallRow => ({
	assists: 12_345,
	battlepassKillingCamp: 100,
	battlepassTourOfDestruction: 100,
	contractsCompleted: 1234,
	country: { code: "", name: index % 3 === 0 ? "Singapore" : "Philippines" },
	credits: 1_234_567,
	deaths: 23_456,
	gems: 12_345,
	kdr: 2.5,
	kills: 54_321,
	level: 250,
	player: {
		avatar: "",
		name: NAMES[index % NAMES.length] ?? "Player name",
		nameColor: "",
		steamId: `sample-${index}`,
	},
	questsCompleted: 1234,
	rank: index + 1,
	roundsWon: 4321,
	score: 9_876_543,
});

/** Rows the leaderboard page shows in every scope. */
export const SAMPLE_OVERALL_ROWS: OverallRow[] = Array.from(
	{ length: 25 },
	(_, index) => sampleRow(index)
);

/** The Global board: its scope bar shows the regions that always have a chip. */
export const SAMPLE_SCOPE: BoardScope = { kind: "global", players: 12_345 };

const SOME: Metric = 123_456;
const WINDOWS: WindowCounts = {
	"1M": SOME,
	"1w": SOME,
	"1y": SOME,
	"24h": SOME,
};

/** Keys of the overview's General tiles (statistics-dashboard.tsx). */
const GENERAL_KEYS = [
	"assists",
	"communityLevel",
	"contractsCompleted",
	"countries",
	"credits",
	"deaths",
	"gems",
	"hoursBlu",
	"hoursPlayed",
	"hoursRed",
	"hoursSpec",
	"itemsAvailable",
	"itemsInCirculation",
	"kills",
	"players",
	"robotAssists",
	"robotDeaths",
	"robotKills",
	"roundsWon",
	"xp",
];

/** The overview tab's numbers; the other tabs load as an empty panel. */
export const SAMPLE_STATISTICS: StatisticsData = {
	chat: {},
	games: {},
	overview: {
		activity: { comments: SOME, likes: SOME, posts: SOME, subscribed: SOME },
		donations: { currency: "SGD", otherCurrencies: [] },
		events: {
			breakTheSafeAttempts: SOME,
			killingCampLevel: SOME,
			summerChallenge2017Damage: SOME,
			summerWar2017Points: SOME,
			tourOfDestructionLevel: SOME,
		},
		forums: {
			comments: SOME,
			reactions: SOME,
			subscribed: SOME,
			threads: SOME,
		},
		general: Object.fromEntries(GENERAL_KEYS.map((key) => [key, SOME])),
		others: {
			applications: SOME,
			contentPack: SOME,
			couponsClaimed: SOME,
			donationsReceived: SOME,
			gemsExchangeOrders: SOME,
			notifications: SOME,
			refinedCashedOut: SOME,
			reports: SOME,
		},
		players: { new: WINDOWS, played: WINDOWS, returning: WINDOWS },
		website: { emotes: SOME, loggedIn: WINDOWS },
	},
	players: { daily: [], last24h: [], windows: {} },
	servers: { all: [], month: [], table: [] },
};

/** Twelve countries, as many rows as the list shows above its fold. */
const MAP_COUNTRIES = Object.fromEntries(
	["US", "DE", "GB", "SG", "FR", "BR", "PL", "CA", "AU", "SE", "NL", "RU"].map(
		(code, i) => [code, 1000 - i * 70]
	)
);

/** The world map's globe panel and country list. */
export const SAMPLE_WORLD_MAP: WorldMapData = {
	allTime: { countries: MAP_COUNTRIES, total: 12_345 },
	last24h: { countries: MAP_COUNTRIES, total: 1234 },
	markerSource: "heartbeat",
	markers: [],
};
