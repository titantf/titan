// Wire shapes of the bots' ticket routes (routes/discord-tickets.ts and
// routes/steam-chat.ts): what a bot sends to open a ticket, what it gets back,
// and the staff messages it passes on to the player.
import { z } from "zod";

import { objectId } from "../../lib/http";
import { line, optionalText, text } from "../../lib/text-schemas";
import { MAX_TEXT } from "./constants";
import { RELAY_BATCH } from "./relays";
import { TICKET_FILES_MAX } from "./ticket-attachments";

export const chatTicketBody = z.object({
	/** A bug report only: steps or links. */
	details: optionalText(2000),
	kind: z.enum(["bug", "ticket"]),
	message: text(MAX_TEXT),
	/** A ticket only; left out, the message's first line is used. */
	subject: line(150).optional(),
});
export type ChatTicketBody = z.infer<typeof chatTicketBody>;

export const discordTicketBody = chatTicketBody.extend({
	files: z
		.array(
			z.object({
				name: z.string().min(1).max(260),
				size: z.number().int().nonnegative(),
				url: z.url().max(2048),
			})
		)
		.max(TICKET_FILES_MAX)
		.default([]),
});
export type DiscordTicketBody = z.infer<typeof discordTicketBody>;

export const chatTicketAnswer = z.object({
	/** Files that were not kept, and why. */
	skipped: z.array(
		z.object({
			name: z.string(),
			reason: z.enum(["download", "size", "type"]),
		})
	),
	status: z.enum(["opened", "banned", "not_linked", "rate_limited"]),
	ticket: z.object({ number: z.number(), url: z.string() }).nullable(),
});
export type ChatTicketAnswer = z.infer<typeof chatTicketAnswer>;

export const relayListSchema = z.object({
	relays: z.array(
		z.object({
			/** Discord only: the guild invite it is about, answered with buttons. */
			guildInvite: z.string().optional(),
			id: z.string(),
			/** Discord user id or SteamID64. */
			target: z.string(),
			text: z.string(),
			ticket: z.number(),
		})
	),
});

export const relayReportBody = z.object({ sent: z.boolean() });
export const relayReportAnswer = z.object({ recorded: z.boolean() });

export const relayReleaseBody = z.object({
	ids: z.array(objectId).min(1).max(RELAY_BATCH),
});
export const relayReleaseAnswer = z.object({ released: z.number() });
