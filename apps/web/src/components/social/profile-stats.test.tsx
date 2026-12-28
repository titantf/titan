/// <reference types="bun" />

// The profile Statistics tab printed "Level [object Object]" and
// "[object Object] SR" for event levels and Dodgeball records: the number
// component sat inside a template string (#807). These render the tab from a
// profile as GET /api/social/profiles/:id answers it (JSON, numbers only) and
// fail on any raw object, undefined or NaN.
import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import type { ProfileView } from "@/components/social/types";
import { type ProfileRecords, ProfileStatistics } from "./profile-statistics";
import { ProfileStats } from "./profile-stats";

type Stats = ProfileView["stats"];

const UNDEFINED = /\bundefined\b/;
const NAN = /\bNaN\b/;
const VALUE = /<p class="[^"]*font-semibold[^"]*">(.*?)<\/p>/;
const TAG = /<[^>]+>/g;

function apiProfile(stats: Partial<Stats> = {}): ProfileView {
	const profile: ProfileView = {
		activity: {
			commentLiked: 31,
			commentLikes: 42,
			comments: 38,
			forumCommentLiked: 9,
			forumCommentLikes: 16,
			forumComments: 24,
			forumThreadReactions: 7,
			postLiked: 90,
			postLikes: 131,
			posts: 14,
			score: 520,
			subscribed: 3,
			threads: 2,
			threadsReacted: 6,
			threadsSubscribed: 1,
		},
		background: "",
		badgeShowcase: null,
		bio: { html: "", markdown: "" },
		canComment: false,
		canEdit: false,
		casino: {
			coinflipLosses: 12,
			coinflipTotal: 25,
			coinflipWinRate: 52,
			coinflipWins: 13,
			jackpotWins: 1,
			lotteriesWon: 0,
			safesOpened: 4,
		},
		country: "Norway",
		countryCode: "NO",
		customUrl: null,
		enlisted: { at: "2019-03-02T10:00:00.000Z", generation: 2 },
		featuredItems: [],
		isOwner: false,
		isPrivate: false,
		presence: {
			lastSeenGameAt: null,
			lastSeenWebAt: null,
			serverIp: "",
			state: "offline",
		},
		ranking: {
			country: { code: "NO", name: "Norway", rank: 40, total: 900 },
			overall: { rank: 1200, total: 48_000 },
			region: null,
		},
		stats: {
			contractsCompleted: 25,
			credits: 1250,
			deaths: 6100,
			dodgeball: {
				s1: { rating: 1620, topSpeed: 38 },
				s2: { rating: 1840, seasonHigh: 2015, topSpeed: 42 },
			},
			events: { killingCamp: 7, summerChallenge: 0, tourOfDestruction: 12 },
			gems: 30,
			hoursPlayed: 412,
			kdr: 2.105,
			kills: 12_840,
			level: 44,
			lifetimeLevel: 44,
			questsCompleted: 18,
			robotAssists: 310,
			robotDeaths: 90,
			robotKills: 1260,
			roundsWon: 148,
			xp: 80_500,
			...stats,
		},
		statusText: "",
		user: {
			avatar: "/demo/avatars/00.svg",
			badge: null,
			id: "demo",
			legacyId: null,
			level: 44,
			name: "Pyro Pancake",
			nameColor: "",
			plus: false,
			role: "user",
			steamId: "76561198000000000",
			username: null,
		},
		viewable: true,
	};
	// As the page gets it: through JSON.
	return JSON.parse(JSON.stringify(profile)) as ProfileView;
}

const render = (stats?: Partial<Stats>) =>
	renderToStaticMarkup(<ProfileStats profile={apiProfile(stats)} />);

/** The text of the tile labelled `label`, or null when there is none. */
function tile(html: string, label: string): string | null {
	const at = html.indexOf(`>${label}</p>`);
	if (at < 0) {
		return null;
	}
	const value = VALUE.exec(html.slice(at));
	return value?.[1]?.replace(TAG, "") ?? null;
}

describe("ProfileStats", () => {
	test("no stat turns into a raw object, undefined or NaN", () => {
		const html = render();
		expect(html).not.toContain("[object Object]");
		expect(html).not.toMatch(UNDEFINED);
		expect(html).not.toMatch(NAN);
	});

	test("event levels and Dodgeball records show their number and unit", () => {
		const html = render();
		expect(tile(html, "Tour of Destruction")).toBe("Level 12");
		expect(tile(html, "Killing Camp")).toBe("Level 7");
		expect(tile(html, "Season 2 rating")).toBe("1,840 SR");
		expect(tile(html, "Season 2 season high")).toBe("2,015 SR");
		expect(tile(html, "Season 2 top speed")).toBe("42 MPH");
		expect(tile(html, "Season 1 final rating")).toBe("1,620 SR");
		expect(tile(html, "Season 1 top speed")).toBe("38 MPH");
	});

	test("a shortened record keeps its unit on screen and in the exact title", () => {
		const html = render({
			dodgeball: {
				s1: { rating: 0, topSpeed: 0 },
				s2: { rating: 12_400, seasonHigh: 0, topSpeed: 0 },
			},
		});
		expect(html).toContain('title="12,400 SR"');
		expect(html).toContain('<span aria-hidden="true">12.4K SR</span>');
	});

	test("a record the player never set is left out, not shown as 0", () => {
		const html = render({
			dodgeball: {
				s1: { rating: 1620, topSpeed: 0 },
				s2: { rating: 0, seasonHigh: 0, topSpeed: 0 },
			},
		});
		expect(tile(html, "Summer Challenge 2017 (damage)")).toBeNull();
		expect(tile(html, "Season 2 rating")).toBeNull();
		expect(tile(html, "Season 1 top speed")).toBeNull();
		expect(tile(html, "Season 1 final rating")).toBe("1,620 SR");
	});

	test("a section with no record at all is left out", () => {
		const html = render({
			dodgeball: {
				s1: { rating: 0, topSpeed: 0 },
				s2: { rating: 0, seasonHigh: 0, topSpeed: 0 },
			},
			events: { killingCamp: 0, summerChallenge: 0, tourOfDestruction: 0 },
		});
		expect(html).not.toContain(">Events<");
		expect(html).not.toContain(">Dodgeball<");
		expect(html).toContain(">Arcade<");
	});
});

describe("ProfileStatistics", () => {
	const opened = (first?: ProfileRecords) =>
		renderToStaticMarkup(
			<QueryClientProvider client={new QueryClient()}>
				<ProfileStatistics first={first} profile={apiProfile()} />
			</QueryClientProvider>
		);

	test("shows the profile's numbers while the records load", () => {
		const html = opened();
		expect(tile(html, "Tour of Destruction")).toBe("Level 12");
		expect(html).toContain("Loading the records");
	});

	test("shows the records the server read, with nothing left to load", () => {
		const html = opened({
			deathrun: null,
			legends: null,
			missions: {
				invalid: [],
				items: [
					{
						completedAt: "2026-12-01T12:00:00.000Z",
						extended: false,
						id: "mvm_decoy_adv_ambush",
						map: "mvm_decoy",
						name: "Ambush",
						record: false,
						seconds: 600,
						x1000: false,
					},
				],
				runs: { bestRank: null, missions: 1, records: 0, runs: 1, stars: 0 },
				total: 1,
			},
		});
		expect(html).toContain("Ambush");
		expect(html).not.toContain("Loading the records");
	});
});
