// The chat of a party (titantf/titan#2202). Members alone read and write it,
// and a player sees what was said since they joined. Joins, leaves and what
// the leader picks are lines of it too.
//
// GET  /api/servers/party/chat        -> PartyChat
// POST /api/servers/party/chat        { text } -> PartyChat
// POST /api/servers/party/chat/read   { last } I have seen it up to this line
import { z } from "zod";

import type { ChatAuthor } from "./chat";
import { PARTY_CHAT_MAX } from "./party-limits";

export const partyChatInputSchema = z.object({
	text: z.string().trim().min(1).max(PARTY_CHAT_MAX),
});
export const partyChatReadInputSchema = z.object({
	/** The id of the newest line on screen. */
	last: z.string().regex(/^[0-9a-f]{24}$/),
});

/** What happened in the party, told as a line of its chat. */
export const PARTY_CHAT_EVENTS = [
	"join",
	"lead",
	"leave",
	"pick",
	"remove",
] as const;
export type PartyChatEvent = (typeof PARTY_CHAT_EVENTS)[number];

export interface PartyChatLine {
	/** ISO time. */
	at: string;
	/** Who wrote it, or who it is about. */
	author: ChatAuthor;
	id: string;
	kind: PartyChatEvent | "text";
	mine: boolean;
	/** The message; for "pick" what the party plays now; else "". */
	text: string;
}

export interface PartyChat {
	/** Emote name -> picture, for the `:name:` in the lines. */
	emotes: Record<string, string>;
	/** The oldest first. */
	items: PartyChatLine[];
	/** The party it belongs to. */
	partyId: string;
}
