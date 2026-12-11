// Builders shared by the chat unit tests (not imported by app code).

import type {
	ChatAuthor,
	ChatChannel,
	ChatMessage,
} from "@hype/contracts/chat";

export const channel = (overrides: Partial<ChatChannel> = {}): ChatChannel => ({
	connecting: 0,
	countryId: "SG",
	flagId: "",
	id: "203.0.113.5:27015",
	joinable: true,
	kind: "server",
	last: null,
	map: "pl_upward",
	name: "Titan Payload",
	online: true,
	players: 0,
	slots: 24,
	...overrides,
});

export const author = (steamId: string, name = steamId): ChatAuthor => ({
	avatar: "",
	badge: null,
	level: 3,
	levelBucket: 1,
	name,
	nameColor: "",
	steamId,
	userId: `u${steamId}`,
});

let nextId = 0;

/** A message `minute` minutes after the epoch, by `steamId`. */
export const message = (
	steamId: string,
	minute: number,
	overrides: Partial<ChatMessage> = {}
): ChatMessage => {
	nextId += 1;
	return {
		author: author(steamId),
		channel: "global",
		createdAt: new Date(minute * 60_000).toISOString(),
		id: `m${nextId}`,
		map: "",
		message: `hello ${nextId}`,
		mine: false,
		serverName: "",
		web: true,
		...overrides,
	};
};
