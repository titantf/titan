// The answers of a party's chat (./party-chat.ts) for the API docs. The
// handlers are typed against packages/contracts/src/party-chat.ts.
import { PARTY_CHAT_EVENTS } from "@hype/contracts/party-chat";
import { z } from "zod";

/** `ChatAuthor`: these fields are always there, the marks a player wears may be. */
const author = z.looseObject({
	avatar: z.string(),
	badge: z.enum(["root", "admin", "mod", "plus"]).nullable(),
	level: z.number(),
	levelBucket: z.number(),
	name: z.string(),
	nameColor: z.string(),
	steamId: z.string(),
	userId: z.string().nullable(),
});

export const partyChatResponse = z.object({
	/** Emote name -> picture. */
	emotes: z.record(z.string(), z.string()),
	/** The oldest first. */
	items: z.array(
		z.object({
			at: z.string(),
			author,
			id: z.string(),
			kind: z.enum([...PARTY_CHAT_EVENTS, "text"]),
			mine: z.boolean(),
			text: z.string(),
		})
	),
	partyId: z.string(),
});

export const partyChatReadResponse = z.object({ ok: z.literal(true) });
