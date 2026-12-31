/// <reference types="bun" />

/** Which live hints make the page look for a new mention, and which do not. */
import { expect, test } from "bun:test";
import { type LiveHint, ME_PROFILE_HINT } from "@hype/contracts/live";

import { keysForHint } from "@/lib/live/topics";

import { mayTellOfMention } from "./mention-sound";

const PROFILE: LiveHint = { id: ME_PROFILE_HINT, topic: "me" };
const NOTICE: LiveHint = { topic: "me" };

test("ten balance changes and one notification: one request instead of eleven", () => {
	const messages = [...Array.from({ length: 10 }, () => [PROFILE]), [NOTICE]];
	const before = messages.filter((hints) =>
		hints.some(({ topic }) => topic === "me")
	);
	expect(before).toHaveLength(11);
	expect(messages.filter(mayTellOfMention)).toHaveLength(1);
});

test("looks when a notification comes with other changes, and for an id it does not know", () => {
	expect(mayTellOfMention([PROFILE, NOTICE])).toBe(true);
	expect(mayTellOfMention([{ topic: "servers" }, NOTICE])).toBe(true);
	expect(mayTellOfMention([{ id: "later", topic: "me" }])).toBe(true);
	expect(mayTellOfMention([{ topic: "servers" }, PROFILE])).toBe(false);
	expect(mayTellOfMention([])).toBe(false);
});

test("a profile change still refreshes the balances and the unread count", () => {
	expect(keysForHint(PROFILE)).toEqual(keysForHint(NOTICE));
});
