// Global chat to and from the Discord chat channel (titantf/titan#194), for the
// Discord presence service. Mounted under /api/discord/bot behind the bot's
// token (./discord.ts); the rules are in services/chat/discord-bridge.ts.
// Discord ids travel in bodies only, so no URL or request log names a member.
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import {
	DISCORD_LINE_RESULTS,
	deleteDiscordLines,
	listenForDiscord,
	postDiscordLine,
} from "../services/chat/discord-bridge";

const snowflake = z.string().regex(/^\d{15,22}$/);
/** Messages one delete may name (Discord's own bulk limit). */
const MAX_DELETES = 100;

export const discordChatRoutes = (auth: string) =>
	new Hono<AppEnv>()
		.post(
			"/chat/listen",
			describe({
				description: `${auth} Lines of global chat for the Discord channel after cursor, as Markdown-safe text. Sending a cursor says that all lines up to it are posted; done says only that and answers at once. Without a cursor it answers at once with what came after the last cursor sent. With nothing to say the call stays open for up to 8 seconds. Lines that came from Discord are left out. A line can come twice after a restart: drop known ids.`,
				response: z.object({
					cursor: z.string(),
					lines: z.array(z.object({ id: z.string(), line: z.string() })),
				}),
				summary: "Global chat lines for Discord",
				tags: ["discord"],
			}),
			validate(
				"json",
				z.object({
					cursor: z.string().max(100).optional(),
					done: z.boolean().optional(),
				})
			),
			async (c) =>
				c.json(
					await listenForDiscord({
						...c.req.valid("json"),
						signal: c.req.raw.signal,
					})
				)
		)
		.post(
			"/chat/post",
			describe({
				description: `${auth} One message of the Discord channel into global chat. name is what the member goes by there, username their Discord username: it shows beside the name of a member who does not show as their player. The same message twice is one line. result tells what happened: posted, duplicate, empty (nothing to show, or a command), late (over two minutes old), limited (too many lines) or refused (the linked player is banned, gagged or muted).`,
				response: z.object({ result: z.enum(DISCORD_LINE_RESULTS) }),
				summary: "Post a Discord message to global chat",
				tags: ["discord"],
			}),
			validate(
				"json",
				z.object({
					discordId: snowflake,
					messageId: snowflake,
					name: z.string().max(100),
					text: z.string().max(4000),
					username: z.string().max(100).optional(),
				})
			),
			async (c) => {
				const result = await postDiscordLine(c.req.valid("json"));
				// What happened, never to whom.
				c.get("log")?.set({ discord: { chat: { result } } });
				return c.json({ result });
			}
		)
		.post(
			"/chat/delete",
			describe({
				description: `${auth} Removes the global chat lines of messages that were deleted in Discord. removed is how many there were.`,
				response: z.object({ removed: z.number() }),
				summary: "Remove deleted Discord messages from global chat",
				tags: ["discord"],
			}),
			validate(
				"json",
				z.object({
					messageIds: z.array(snowflake).min(1).max(MAX_DELETES),
				})
			),
			async (c) =>
				c.json({
					removed: await deleteDiscordLines(c.req.valid("json").messageIds),
				})
		);
