// Layout-only samples for the social skeletons (Skullet measures them while
// the real data loads; they are never shown). Avatars are empty so nothing
// loads an image.
import type { FollowRow } from "./follow-queries";
import type {
	AuthorSummary,
	FeedComment,
	ProfileAnalysis,
	ProfileSession,
	ThreadCard,
	WallComment,
} from "./types";

const author = (index: number, name: string, level: number): AuthorSummary => ({
	avatar: "",
	badge: null,
	id: `sample-player-${index}`,
	legacyId: null,
	level,
	name,
	nameColor: "",
	plus: false,
	role: "user",
	steamId: `7656119800000010${index}`,
	username: null,
});

const OWNER = author(1, "Payload Pusher", 42);

const AUTHORS = [
	OWNER,
	author(2, "Medic Main", 17),
	author(3, "Sniper Sam", 63),
	author(4, "Rocket Jumper", 28),
	author(5, "Uber Ready", 9),
	author(6, "Spy Crab", 35),
	author(7, "Engie Nest", 51),
	author(8, "Heavy Lunch", 22),
];

const pick = (i: number) => AUTHORS[i % AUTHORS.length] ?? OWNER;

const at = (minutesAgo: number) =>
	new Date(Date.UTC(2026, 11, 10, 12) - minutesAgo * 60_000).toISOString();

const TEXTS = [
	"Great round last night, that last push on Upward was close.",
	"Anyone up for a few games on the payload server later?",
	"Thanks for the trade, everything went smooth.",
	"Nice loadout, where did you get that hat?",
	"gg, see you on the next map",
	"That uber at the last point was perfectly timed.",
];

const text = (i: number) => TEXTS[i % TEXTS.length] ?? "";

/** Comments under a post. */
export const SAMPLE_FEED_COMMENTS: FeedComment[] = TEXTS.map((message, i) => ({
	author: pick(i),
	byPostAuthor: i === 2,
	canDelete: false,
	canReport: true,
	createdAt: at(10 + i * 7),
	html: `<p>${message}</p>`,
	id: `sample-comment-${i}`,
	likeCount: i % 3,
	liked: false,
	likedByPostAuthor: false,
	message,
	postId: "sample-post",
}));

/** Comments on a profile wall. */
export const SAMPLE_WALL: WallComment[] = TEXTS.map((message, i) => ({
	author: pick(i + 3),
	canDelete: false,
	createdAt: at(30 + i * 45),
	html: `<p>${message}</p>`,
	id: `sample-wall-${i}`,
}));

/** Rows of a followers or following list. */
export const SAMPLE_FOLLOWS: FollowRow[] = AUTHORS.map((player, i) => ({
	following: i % 2 === 0,
	followsYou: i % 3 === 0,
	player,
	since: at(600 + i * 1440),
}));

const TITLES = [
	"Server rotation ideas for the new season",
	"Best loadouts for payload maps",
	"Looking for a team for the next cup",
	"Map feedback: the new koth layout",
	"Trading guide for new players",
	"Bug report: scoreboard shows wrong team",
];

/** Forum threads started by a player. */
export const SAMPLE_THREADS: ThreadCard[] = TITLES.map((title, i) => ({
	author: OWNER,
	commentCount: 4 + i * 3,
	createdAt: at(1440 * (i + 1)),
	excerpt: text(i),
	id: `sample-thread-${i}`,
	lastActivityAt: at(120 * (i + 1)),
	locked: false,
	pinned: false,
	poll: false,
	tags: [{ color: "#4c7ab5", id: "sample-tag", name: "General" }],
	title,
	viewCount: 120 + i * 37,
}));

const SERVERS = [
	"Titan Payload #1",
	"Titan Koth #2",
	"Titan 2Fort 24/7",
	"Titan MvM #1",
];
const MAPS = ["pl_upward", "koth_viaduct", "ctf_2fort", "mvm_coaltown"];

/** Recent game sessions. */
export const SAMPLE_PROFILE_SESSIONS: ProfileSession[] = Array.from(
	{ length: 8 },
	(_, i) => ({
		endedAt: at(90 * (i + 1)),
		id: `sample-session-${i}`,
		ip: "",
		map: MAPS[i % MAPS.length] ?? "",
		reason: "Disconnect by user.",
		seconds: 900 + i * 610,
		server: SERVERS[i % SERVERS.length] ?? "",
	})
);

/** A week of play (one bucket a day). */
export const SAMPLE_ANALYSIS: ProfileAnalysis = {
	buckets: Array.from({ length: 7 }, (_, i) => ({
		label: `2026-12-${String(i + 4).padStart(2, "0")}`,
		seconds: 3600 + i * 1800,
		sessions: 2 + (i % 4),
	})),
	playtime: { blu: 180_000, red: 160_000, spectator: 8000, total: 348_000 },
	range: "week",
	servers: SERVERS.map((server, i) => ({
		ip: `sample-${i}`,
		seconds: 72_000 - i * 9000,
		server,
		sessions: 40 - i * 6,
	})),
};
