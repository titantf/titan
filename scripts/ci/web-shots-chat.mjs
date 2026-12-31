// Test data of the chat (#766) for the Web shots workflow, the set "chat" of
// web-shots-fixtures.mjs. The chat page is drawn on the server, which knows no
// test player, so this is the mini chat in the corner of any other page: steps
// "store:hype.miniChat.dock=open" and "reload" first. Three made-up players
// write there, with every mark a name can carry.

const GLOBAL = "global";
const at = (minute) =>
	new Date(Date.UTC(2026, 11, 24, 9, minute)).toISOString();

const author = (number, name, look) => ({
	avatar: "",
	badge: null,
	flair: null,
	level: 12,
	levelBucket: 10,
	name,
	nameColor: "",
	steamId: String(number),
	userId: `test-player-${number}`,
	...look,
});
const CONTRIBUTOR = { repos: [{ commits: 12, repo: "titantf/titan" }] };
const GUILD = {
	color: "#3b82f6",
	emblem: "star",
	name: "Test Guild",
	tag: "TEST",
};
const PLAYERS = [
	author(1, "Test Admin", {
		badge: "admin",
		contributor: CONTRIBUTOR,
		guild: GUILD,
		nameColor: "47FFAF",
	}),
	author(2, "Test Contributor", { contributor: CONTRIBUTOR }),
	author(3, "Test Guild Member With A Long Name", { guild: GUILD }),
];
const LINES = [
	"Test line with every mark",
	"Test line by a contributor",
	"Test line by a guild member",
];

const messages = LINES.map((message, index) => ({
	author: PLAYERS[index],
	channel: GLOBAL,
	createdAt: at(index),
	id: String(index + 1).padStart(24, "0"),
	map: "",
	message,
	mine: false,
	serverName: "",
	web: true,
}));
const cursor = {
	after: messages.at(-1).id,
	before: null,
	eventsAfter: null,
};

const MISSED = "0".repeat(23) + (LINES.length + 1);

/** A read of the lines after the ones above: one came while the page was away. */
export const missedLine = {
	cursor: { ...cursor, after: MISSED },
	emotes: {},
	events: [],
	hasMore: false,
	items: [
		{
			...messages[1],
			createdAt: at(LINES.length),
			id: MISSED,
			message: "Test line sent while the page was away",
		},
	],
	maps: [],
};

export const chat = (viewer) => () => ({
	reads: {
		"/api/chat/channels": () => ({
			channels: [
				{
					connecting: 0,
					countryId: "",
					flagId: "",
					id: GLOBAL,
					joinable: true,
					kind: "global",
					last: null,
					map: "",
					name: "Global",
					online: true,
					players: PLAYERS.length,
					slots: 0,
				},
			],
			emotes: {},
			global: { players: PLAYERS.length, slots: 0 },
		}),
		[`/api/chat/channels/${GLOBAL}`]: () => ({
			channel: { id: GLOBAL, map: "", name: "Global" },
			cursor,
			emotes: {},
			events: [],
			hasMore: false,
			items: messages,
			maps: [],
			players: PLAYERS,
		}),
		"/api/chat/messages": () => ({
			cursor,
			emotes: {},
			events: [],
			hasMore: false,
			items: [],
			maps: [],
		}),
		"/api/core/viewer": () => viewer,
	},
	writes: [],
});
