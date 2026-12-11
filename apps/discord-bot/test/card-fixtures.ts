// Fixture data for the image cards: the shapes the backend sends, with names
// in several scripts and edge cases (long names, no country, private).
import type { LeaderboardRow, PlayerCard } from "../src/backend";
import type { CardSpec } from "../src/cards/frame";
import type { Board } from "../src/definitions";

export const SITE_HOST = "hype.titan.tf";

/** A 1x1 PNG, standing in for a Steam avatar. */
export const TINY_PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
	"base64"
);

export const AVATAR_URL =
	"https://avatars.steamstatic.com/0000000000000000000000000000000000000001_full.jpg";

export const fixturePlayer = (over: Partial<PlayerCard> = {}): PlayerCard => ({
	avatar: AVATAR_URL,
	country: { code: "DE", name: "Germany" },
	deaths: 4210,
	kdr: 2.31,
	kills: 9725,
	level: 87,
	name: "Fixture Player",
	private: false,
	rank: { country: 3, overall: 12, total: 48_213 },
	score: 1_284_530,
	steamId: "76561198000000001",
	...over,
});

const NAMES = [
	"Fixture Alpha",
	"Фикстура Браво",
	"フィクスチャ",
	"Fixture with a very long name that runs on and on",
	"Fixture Ñandú",
	"Φιξτσερ",
	"Fixture [x](https://e.x) @everyone",
	"픽스처",
	"Fixture Ten",
	"Fixture Eleven",
];
const CODES = ["us", "ru", "jp", "gb", "ar", "gr", null, "kr", "se", "ca"];

export function fixtureRows(board: Board, count = 10): LeaderboardRow[] {
	return Array.from({ length: count }, (_, i) => {
		const base = { countryCode: CODES[i] ?? null, rank: i + 1 };
		if (board === "countries") {
			return {
				...base,
				countryCode: CODES[i] ?? "fr",
				name:
					[
						"United States",
						"Russia",
						"Japan",
						"United Kingdom",
						"Argentina",
						"Greece",
						"France",
						"South Korea",
						"Sweden",
						"Canada",
					][i] ?? "France",
				players: 1200 - i * 97,
				score: 98_000_000 - i * 6_400_000,
			};
		}
		if (board === "dodgeball") {
			return {
				...base,
				name: NAMES[i] ?? "Fixture",
				skillRating: 2410 - i * 41,
				topSpeed: 1180 - i * 57,
			};
		}
		return {
			...base,
			kdr: 3.42 - i * 0.21,
			level: 99 - i * 3,
			name: NAMES[i] ?? "Fixture",
			score: 2_481_220 - i * 131_877,
		};
	});
}

/** Every card the bot can draw, by sample file name. */
export const SAMPLE_SPECS: Record<string, CardSpec> = {
	"leaderboard-countries": {
		board: "countries",
		kind: "leaderboard",
		rows: fixtureRows("countries"),
		site: SITE_HOST,
	},
	"leaderboard-dodgeball": {
		board: "dodgeball",
		kind: "leaderboard",
		rows: fixtureRows("dodgeball"),
		site: SITE_HOST,
	},
	"leaderboard-overall": {
		board: "overall",
		kind: "leaderboard",
		rows: fixtureRows("overall"),
		site: SITE_HOST,
	},
	"leaderboard-short": {
		board: "overall",
		kind: "leaderboard",
		rows: fixtureRows("overall", 3),
		site: SITE_HOST,
	},
	rank: { kind: "rank", player: fixturePlayer(), site: SITE_HOST },
	"rank-no-avatar-no-country": {
		kind: "rank",
		player: fixturePlayer({
			avatar: null,
			country: null,
			name: "Фикстура без флага",
			rank: { country: null, overall: 48_213, total: 48_213 },
		}),
		site: SITE_HOST,
	},
	"rank-private": {
		kind: "rank",
		player: fixturePlayer({ name: "Fixture Private", private: true }),
		site: SITE_HOST,
	},
};
