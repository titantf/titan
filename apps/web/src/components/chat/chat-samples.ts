// Layout only: made-up chat data Skullet measures the chat skeletons from
// (components/site/skullet.tsx). None of it is ever shown.

import type {
	ChatAuthor,
	ChatChannel,
	ChatMessage,
	EmoteItem,
} from "@hype/contracts/chat";

import type { Entry } from "./message-groups";

const channel = (
	n: number,
	name: string,
	map: string,
	players: number
): ChatChannel => ({
	connecting: 0,
	countryId: "",
	flagId: "",
	id: `203.0.113.${n}:27015`,
	joinable: true,
	kind: "server",
	last: null,
	map,
	name,
	online: true,
	players,
	slots: 24,
});

const GLOBAL: ChatChannel = {
	...channel(0, "Global", "", 0),
	id: "global",
	kind: "global",
};

/** The chat page's list pane: Global and six servers. */
export const SAMPLE_CHANNELS: ChatChannel[] = [
	GLOBAL,
	channel(1, "Titan Payload #1", "pl_upward", 22),
	channel(2, "Titan 2Fort 24/7", "ctf_2fort", 18),
	channel(3, "Titan Koth Rotation", "koth_viaduct", 12),
	channel(4, "Titan Payload #2", "pl_badwater", 9),
	channel(5, "Titan Trade Server", "trade_plaza", 6),
	channel(6, "Titan Arena", "arena_well", 3),
];

/** The mini chat's dropdown: five one-line rows. */
export const SAMPLE_CHANNELS_COMPACT: ChatChannel[] = SAMPLE_CHANNELS.slice(
	0,
	5
);

/** A channel name of the usual length, for the open channel's header. */
export const SAMPLE_CHANNEL_NAME = "Titan Payload #1";

const author = (n: number, name: string): ChatAuthor => ({
	avatar: "",
	badge: null,
	level: 12,
	levelBucket: 1,
	name,
	nameColor: "",
	steamId: `7656119800000000${n}`,
	userId: `sample-user-${n}`,
});

const MINUTE = 60_000;
const START = Date.parse("2026-12-10T18:00:00.000Z");

const message = (
	n: number,
	who: ChatAuthor,
	text: string,
	mine = false
): Entry => {
	const msg: ChatMessage = {
		author: who,
		channel: "global",
		createdAt: new Date(START + n * MINUTE * 6).toISOString(),
		id: `sample-message-${n}`,
		map: "",
		message: text,
		mine,
		serverName: "",
		web: true,
	};
	return { id: msg.id, kind: "msg", msg };
};

const OTHER = author(1, "Heavy Weapons Guy");
const FRIEND = author(2, "Scout");
const ME = author(3, "Medic");

/** A short conversation: others on the left, the viewer's own on the right. */
export const SAMPLE_ENTRIES: Entry[] = [
	message(0, OTHER, "anyone up for a payload round?"),
	message(1, FRIEND, "sure, which server"),
	message(2, ME, "the upward one has space", true),
	message(3, OTHER, "joining now, bring the uber"),
	message(4, ME, "on my way", true),
];

const emote = (n: number, mine: boolean, isFavourite: boolean): EmoteItem => ({
	createdAt: "2026-06-01T12:00:00.000Z",
	creator: OTHER,
	deletableUntil: null,
	description: "",
	favouritedAt: null,
	favourites: 0,
	id: `sample-emote-${n}`,
	image: "",
	isFavourite,
	mine,
	name: `emote${n}`,
});

/** The emote menu: a row of the viewer's own, a row of favourites, two rows of the rest. */
export const SAMPLE_EMOTES: EmoteItem[] = Array.from({ length: 32 }, (_, n) =>
	emote(n, n < 8, n >= 8 && n < 16)
);
